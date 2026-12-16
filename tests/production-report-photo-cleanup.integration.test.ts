import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanupOrphanProductionReportPhotos,
  withProductionPhotoLock,
} from "../src/lib/production-report-photo-cleanup";

vi.mock("../src/lib/connect-mongodb", () => ({ default: vi.fn() }));
vi.mock("../src/lib/project-auth", () => ({
  requireProjectAccess: vi.fn(async () => ({
    userId: "test-user",
    companyId: "test-company",
    projectId: "test-project",
    role: "worker",
  })),
}));
vi.mock("../src/lib/project-access-repository", () => ({
  projectAccessRepository: {
    findProfile: vi.fn(async () => ({
      id: "test-worker",
      clerkUserId: "test-user",
      companyId: "test-company",
    })),
  },
}));
vi.mock("../src/lib/models/project", () => ({
  Project: {
    findOne: () => ({ lean: async () => ({
      geofence: { type: "Polygon", coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]] },
      gpsAccuracyThresholdMeters: 50,
      subZones: [],
    }) }),
  },
}));
vi.mock("../src/lib/models/work-package", async (importOriginal) => ({
  ...await importOriginal<typeof import("../src/lib/models/work-package")>(),
  WorkPackage: {
    findOne: () => ({ lean: async () => ({
      _id: new mongoose.mongo.ObjectId("cccccccccccccccccccccccc"),
      unit: "SF",
    }) }),
  },
}));

import { POST as uploadPhoto } from "../src/app/api/v1/projects/[id]/production-reports/photos/route";
import { POST as createReport } from "../src/app/api/v1/projects/[id]/production-reports/route";

const uri = process.env.CREWCOME_PHOTO_TEST_MONGO_URI;
const integration = uri ? describe : describe.skip;

integration("production photo cleanup with MongoDB transactions", () => {
  const now = new Date("2026-01-10T00:00:00.000Z");
  const cutoff = new Date("2026-01-07T00:00:00.000Z");
  const dbName = `crewcome_photo_test_${new mongoose.Types.ObjectId()}`;

  beforeAll(async () => {
    if (!uri) throw new Error("An isolated test MongoDB URI is required.");
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
  });

  beforeEach(async () => {
    await mongoose.connection.db!.dropDatabase();
  });

  afterAll(async () => {
    if (mongoose.connection.db) await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  });

  async function photo(uploadDate: Date) {
    const id = new mongoose.mongo.ObjectId();
    const db = mongoose.connection.db!;
    await db.collection("productionReportPhotos.files").insertOne({
      _id: id,
      length: 1,
      chunkSize: 1,
      uploadDate,
      filename: "test",
    });
    await db.collection("productionReportPhotos.chunks").insertOne({
      files_id: id,
      n: 0,
      data: Buffer.from([1]),
    });
    return id;
  }

  it("deletes old orphan files and chunks, but preserves linked and recent photos", async () => {
    const orphan = await photo(cutoff);
    const linked = await photo(cutoff);
    const recent = await photo(new Date(cutoff.getTime() + 1));
    const db = mongoose.connection.db!;
    await db.collection("production_reports").insertOne({
      photoId: linked.toHexString().toUpperCase(),
    });

    expect(await cleanupOrphanProductionReportPhotos(now)).toEqual({
      deleted: 1,
      blockedByExternalPhotoUrls: false,
    });
    expect(await db.collection("productionReportPhotos.files").findOne({ _id: orphan })).toBeNull();
    expect(await db.collection("productionReportPhotos.chunks").countDocuments({ files_id: orphan })).toBe(0);
    expect(await db.collection("productionReportPhotos.files").findOne({ _id: linked })).not.toBeNull();
    expect(await db.collection("productionReportPhotos.files").findOne({ _id: recent })).not.toBeNull();
  });

  it("suspends deletion when any report has an external photo URL", async () => {
    const id = await photo(cutoff);
    const db = mongoose.connection.db!;
    await db.collection("production_reports").insertOne({ photoUrl: "https://example.test/photo" });

    expect(await cleanupOrphanProductionReportPhotos(now)).toEqual({
      deleted: 0,
      blockedByExternalPhotoUrls: true,
    });
    expect(await db.collection("productionReportPhotos.files").findOne({ _id: id })).not.toBeNull();
  });

  it("does not delete a photo while a concurrent report links it", async () => {
    const id = await photo(cutoff);
    const db = mongoose.connection.db!;
    let release!: () => void;
    let locked!: () => void;
    const reachedLock = new Promise<void>((resolve) => { locked = resolve; });
    const continueLinking = new Promise<void>((resolve) => { release = resolve; });
    const linking = withProductionPhotoLock(async (session) => {
      locked();
      await continueLinking;
      await db.collection("production_reports").insertOne(
        { photoId: id.toHexString() },
        { session },
      );
    });
    await reachedLock;
    const cleanup = cleanupOrphanProductionReportPhotos(now);
    release();
    await linking;
    expect((await cleanup).deleted).toBe(0);
    expect(await db.collection("productionReportPhotos.files").findOne({ _id: id })).not.toBeNull();
  });

  it("suspends cleanup if a concurrent report adds a photo URL", async () => {
    const id = await photo(cutoff);
    const db = mongoose.connection.db!;
    let release!: () => void;
    let locked!: () => void;
    const reachedLock = new Promise<void>((resolve) => { locked = resolve; });
    const continueLinking = new Promise<void>((resolve) => { release = resolve; });
    const linking = withProductionPhotoLock(async (session) => {
      locked();
      await continueLinking;
      await db.collection("production_reports").insertOne(
        { photoUrl: "https://example.test/photo" },
        { session },
      );
    });
    await reachedLock;
    const cleanup = cleanupOrphanProductionReportPhotos(now);
    release();
    await linking;
    expect(await cleanup).toEqual({ deleted: 0, blockedByExternalPhotoUrls: true });
    expect(await db.collection("productionReportPhotos.files").findOne({ _id: id })).not.toBeNull();
  });

  it("allows an offline retry to upload again using the same upload ID after cleanup", async () => {
    const uploadId = "11111111-1111-4111-8111-111111111111";
    const upload = () => uploadPhoto(
      new Request("http://localhost/photo", {
        method: "POST",
        headers: { "content-type": "image/jpeg", "x-photo-upload-id": uploadId },
        body: new Uint8Array([1, 2, 3]),
      }),
      { params: Promise.resolve({ id: "test-project" }) },
    );
    const first = await upload();
    expect(first.status).toBe(201);
    const { photoId } = await first.json();
    await mongoose.connection.db!.collection("productionReportPhotos.files").updateOne(
      { _id: new mongoose.mongo.ObjectId(photoId) },
      { $set: { uploadDate: cutoff } },
    );
    expect((await cleanupOrphanProductionReportPhotos(now)).deleted).toBe(1);

    const retry = await upload();
    expect(retry.status).toBe(201);
    const uploaded = await retry.json();
    expect(uploaded.photoId).not.toBe(photoId);
    expect(uploaded.uploadId).toBe(uploadId);
  });

  it("resumes a bounded scan past linked photos on a later run", async () => {
    const db = mongoose.connection.db!;
    const linked = Array.from({ length: 501 }, () => new mongoose.mongo.ObjectId());
    await db.collection("productionReportPhotos.files").insertMany(
      linked.map((_id) => ({ _id, length: 1, chunkSize: 1, uploadDate: cutoff, filename: "test" })),
    );
    await db.collection("production_reports").insertMany(
      linked.map((_id) => ({ photoId: _id.toHexString() })),
    );
    const orphan = await photo(new Date(cutoff.getTime() + 1));
    const later = new Date(now.getTime() + 1);
    expect((await cleanupOrphanProductionReportPhotos(later)).deleted).toBe(0);
    expect((await cleanupOrphanProductionReportPhotos(later)).deleted).toBe(1);
    expect(await db.collection("productionReportPhotos.files").findOne({ _id: orphan })).toBeNull();
  }, 30000);

  it("keeps the report and photo consistent when the real report route races cleanup", async () => {
    const upload = await uploadPhoto(
      new Request("http://localhost/photo", {
        method: "POST",
        headers: {
          "content-type": "image/jpeg",
          "x-photo-upload-id": "22222222-2222-4222-8222-222222222222",
        },
        body: new Uint8Array([1, 2, 3]),
      }),
      { params: Promise.resolve({ id: "test-project" }) },
    );
    expect(upload.status).toBe(201);
    const { photoId } = await upload.json();
    const db = mongoose.connection.db!;
    await db.collection("productionReportPhotos.files").updateOne(
      { _id: new mongoose.mongo.ObjectId(photoId) },
      { $set: { uploadDate: cutoff } },
    );

    const report = createReport(
      new Request("http://localhost/report", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          workPackageId: "cccccccccccccccccccccccc",
          workDate: "2026-01-07",
          completedQuantity: 1,
          photoId,
          gps: { lat: 5, lng: 5, accuracyMeters: 5, deviceCapturedAt: "2026-01-07T12:00:00Z" },
        }),
      }),
      { params: Promise.resolve({ id: "test-project" }) },
    );
    const [response] = await Promise.all([report, cleanupOrphanProductionReportPhotos(now)]);
    const file = await db.collection("productionReportPhotos.files").findOne({
      _id: new mongoose.mongo.ObjectId(photoId),
    });
    const saved = await db.collection("production_reports").findOne({ photoId });
    expect([201, 404]).toContain(response.status);
    expect(Boolean(saved)).toBe(response.status === 201);
    expect(Boolean(file)).toBe(response.status === 201);
  });
});
