import mongoose from "mongoose";
import {
  MAX_PRODUCTION_REPORT_PHOTO_BYTES,
  PRODUCTION_REPORT_PHOTO_CONTENT_TYPES,
  type ProductionReportPhotoContentType,
} from "./production-report-photo-policy";

export {
  MAX_PRODUCTION_REPORT_PHOTO_BYTES,
  PRODUCTION_REPORT_PHOTO_CONTENT_TYPES,
};
export type { ProductionReportPhotoContentType };

export const PRODUCTION_REPORT_PHOTO_BUCKET = "productionReportPhotos";

const indexPromises = new WeakMap<object, Promise<void>>();

export function getProductionReportPhotoBucket() {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error("MongoDB must be connected before accessing report photos.");
  }
  return new mongoose.mongo.GridFSBucket(db, {
    bucketName: PRODUCTION_REPORT_PHOTO_BUCKET,
  });
}

export async function ensureProductionReportPhotoUploadIndex(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error("MongoDB must be connected before indexing report photos.");
  }

  let indexPromise = indexPromises.get(db);
  if (!indexPromise) {
    indexPromise = db
      .collection(`${PRODUCTION_REPORT_PHOTO_BUCKET}.files`)
      .createIndex(
        {
          "metadata.projectId": 1,
          "metadata.submittedByUserId": 1,
          "metadata.uploadId": 1,
        },
        {
          unique: true,
          partialFilterExpression: {
            "metadata.uploadId": { $type: "string" },
          },
          name: "project_submitter_upload_unique",
        },
      )
      .then(() => undefined);
    indexPromises.set(db, indexPromise);
  }

  try {
    await indexPromise;
  } catch (error) {
    indexPromises.delete(db);
    throw error;
  }
}

export async function findProductionReportPhoto({
  photoId,
  projectId,
  submittedByUserId,
  session,
}: {
  photoId: mongoose.mongo.ObjectId;
  projectId: string;
  submittedByUserId?: string;
  session?: mongoose.mongo.ClientSession;
}) {
  const bucket = getProductionReportPhotoBucket();
  return bucket
    .find(
      {
        _id: photoId,
        "metadata.projectId": projectId,
        ...(submittedByUserId && { "metadata.submittedByUserId": submittedByUserId }),
      },
      session ? { session } : undefined,
    )
    .limit(1)
    .next();
}
