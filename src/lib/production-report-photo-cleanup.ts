import mongoose from "mongoose";
import { PRODUCTION_REPORT_PHOTO_BUCKET } from "./production-report-photo-storage";

const RETENTION_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_DELETIONS_PER_RUN = 100;
const MAX_CANDIDATES_PER_RUN = 500;
const LOCK_ID = "production-report-photos";
const PHOTO_ID_COLLATION = { locale: "en", strength: 2 } as const;

type PhotoLock = {
  _id: string;
  revision: number;
  scanCursor?: { uploadDate: Date; id: mongoose.mongo.ObjectId };
};

function database() {
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB must be connected before managing photos.");
  return db;
}

export async function withProductionPhotoLock<T>(
  operation: (session: mongoose.mongo.ClientSession) => Promise<T>,
): Promise<T> {
  const lock = database().collection<PhotoLock>("productionPhotoLocks");
  await lock.updateOne(
    { _id: LOCK_ID },
    { $setOnInsert: { revision: 0 } },
    { upsert: true },
  );
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      await lock.updateOne({ _id: LOCK_ID }, { $inc: { revision: 1 } }, { session });
      return operation(session);
    });
  } finally {
    await session.endSession();
  }
}

export async function cleanupOrphanProductionReportPhotos(now = new Date()) {
  const db = database();
  const files = db.collection(`${PRODUCTION_REPORT_PHOTO_BUCKET}.files`);
  const chunks = db.collection(`${PRODUCTION_REPORT_PHOTO_BUCKET}.chunks`);
  const reports = db.collection("production_reports");
  const lock = db.collection<PhotoLock>("productionPhotoLocks");
  const cutoff = new Date(now.getTime() - RETENTION_MS);
  await files.createIndex({ uploadDate: 1, _id: 1 }, { name: "cleanup_scan" });
  await reports.createIndex(
    { photoId: 1 },
    { name: "cleanup_photo_reference", collation: PHOTO_ID_COLLATION },
  );
  await reports.createIndex(
    { photoUrl: 1 },
    { name: "cleanup_external_photo_url", sparse: true },
  );
  let deleted = 0;
  let blockedByExternalPhotoUrls = false;

  for (let scanned = 0; scanned < MAX_CANDIDATES_PER_RUN; scanned++) {
    const result = await withProductionPhotoLock(async (session) => {
      if (await reports.findOne({ photoUrl: { $exists: true, $ne: null } }, { session, projection: { _id: 1 } })) {
        return "blocked" as const;
      }
      const state = await lock.findOne({ _id: LOCK_ID }, { session });
      if (!state) throw new Error("Production photo cleanup lock is missing.");
      const cursor = state.scanCursor;
      const candidate = await files.findOne(
        {
          uploadDate: { $lte: cutoff },
          ...(cursor && {
            $or: [
              { uploadDate: { $gt: cursor.uploadDate } },
              { uploadDate: cursor.uploadDate, _id: { $gt: cursor.id } },
            ],
          }),
        },
        { session, sort: { uploadDate: 1, _id: 1 } },
      );
      if (!candidate) {
        await lock.updateOne({ _id: LOCK_ID }, { $unset: { scanCursor: "" } }, { session });
        return "done" as const;
      }
      if (!(candidate._id instanceof mongoose.mongo.ObjectId) || !(candidate.uploadDate instanceof Date)) {
        throw new Error("Production photo has an unsupported identifier or upload date.");
      }
      const linked = await reports.findOne(
        { photoId: candidate._id.toHexString() },
        { session, projection: { _id: 1 }, collation: PHOTO_ID_COLLATION },
      );
      if (!linked) {
        await chunks.deleteMany({ files_id: candidate._id }, { session });
        await files.deleteOne({ _id: candidate._id }, { session });
      }
      await lock.updateOne(
        { _id: LOCK_ID },
        { $set: { scanCursor: { uploadDate: candidate.uploadDate, id: candidate._id } } },
        { session },
      );
      return linked ? "linked" as const : "deleted" as const;
    });

    if (result === "blocked") {
      blockedByExternalPhotoUrls = true;
      break;
    }
    if (result === "done") break;
    if (result === "deleted" && ++deleted >= MAX_DELETIONS_PER_RUN) break;
  }

  return { deleted, blockedByExternalPhotoUrls };
}
