import { beforeEach, describe, expect, it, vi } from "vitest";
import { Readable, Writable } from "node:stream";

const mocks = vi.hoisted(() => ({
  requireProjectAccess: vi.fn(),
  requireProjectProfileId: vi.fn(),
  connectMongo: vi.fn(),
  ensureUploadIndex: vi.fn(),
  getPhotoBucket: vi.fn(),
  findPhoto: vi.fn(),
  bucketFind: vi.fn(),
  openUpload: vi.fn(),
  openDownload: vi.fn(),
}));

vi.mock("../src/lib/project-auth", () => ({
  requireProjectAccess: mocks.requireProjectAccess,
}));

vi.mock("../src/lib/project-access-repository", () => ({
  projectAccessRepository: {},
}));

vi.mock("../src/lib/connect-mongodb", () => ({
  default: mocks.connectMongo,
}));

vi.mock("../src/lib/production-report-api", () => ({
  productionReportApiError: (_error: unknown, fallback: string) =>
    Response.json({ error: fallback }, { status: 500 }),
  requireProjectProfileId: mocks.requireProjectProfileId,
}));

vi.mock("../src/lib/production-report-photo-storage", () => ({
  ensureProductionReportPhotoUploadIndex: mocks.ensureUploadIndex,
  findProductionReportPhoto: mocks.findPhoto,
  getProductionReportPhotoBucket: mocks.getPhotoBucket,
  MAX_PRODUCTION_REPORT_PHOTO_BYTES: 1_048_576,
  PRODUCTION_REPORT_PHOTO_CONTENT_TYPES: [
    "image/jpeg",
    "image/png",
    "image/webp",
  ],
}));

import { POST as uploadPhoto } from "../src/app/api/v1/projects/[id]/production-reports/photos/route";
import { GET as downloadPhoto } from "../src/app/api/v1/projects/[id]/production-reports/photos/[photoId]/route";

const projectId = "project_1";
const workerProfileId = "worker_profile";
const photoId = "eeeeeeeeeeeeeeeeeeeeeeee";

function fakeUploadStream() {
  const stream = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  return Object.assign(stream, {
    abort: vi.fn(async () => {
      stream.destroy();
    }),
  });
}

function emptyPhotoCursor() {
  return {
    limit: vi.fn().mockReturnThis(),
    next: vi.fn().mockResolvedValue(null),
  };
}

function routeParams() {
  return { params: Promise.resolve({ id: projectId }) };
}

describe("production report photo routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireProjectAccess.mockResolvedValue({
      userId: "clerk_worker",
      companyId: "company_1",
      projectId,
      role: "worker",
    });
    mocks.requireProjectProfileId.mockResolvedValue(workerProfileId);
    mocks.connectMongo.mockResolvedValue(undefined);
    mocks.ensureUploadIndex.mockResolvedValue(undefined);
    mocks.bucketFind.mockReturnValue(emptyPhotoCursor());
    mocks.getPhotoBucket.mockReturnValue({
      find: mocks.bucketFind,
      openUploadStreamWithId: mocks.openUpload,
      openDownloadStream: mocks.openDownload,
    });
    mocks.findPhoto.mockResolvedValue(null);
  });

  it("streams a photo to GridFS with project, worker, and retry metadata", async () => {
    const uploadStream = fakeUploadStream();
    mocks.openUpload.mockReturnValue(uploadStream);
    const uploadId = "11111111-1111-4111-8111-111111111111";
    const request = new Request(
      `http://localhost/api/v1/projects/${projectId}/production-reports/photos`,
      {
        method: "POST",
        headers: {
          "Content-Type": "image/jpeg",
          "X-Photo-Upload-Id": uploadId,
        },
        body: new Uint8Array([1, 2, 3]),
      },
    );

    const response = await uploadPhoto(request, routeParams());

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({
      uploadId,
      sizeBytes: 3,
      contentType: "image/jpeg",
      duplicate: false,
    });
    expect(mocks.requireProjectAccess.mock.calls[0].slice(0, 2)).toEqual([
      projectId,
      ["worker"],
    ]);
    expect(mocks.openUpload).toHaveBeenCalledWith(
      expect.objectContaining({ _bsontype: "ObjectId" }),
      "production-report-photo",
      {
        metadata: {
          projectId,
          submittedByUserId: workerProfileId,
          uploadId,
          contentType: "image/jpeg",
        },
      },
    );
  });

  it("rejects streamed photo bytes above the configured limit", async () => {
    const uploadStream = fakeUploadStream();
    mocks.openUpload.mockReturnValue(uploadStream);
    const request = new Request(
      `http://localhost/api/v1/projects/${projectId}/production-reports/photos`,
      {
        method: "POST",
        headers: {
          "Content-Type": "image/jpeg",
          "X-Photo-Upload-Id": "11111111-1111-4111-8111-111111111111",
        },
        body: new Uint8Array(1_048_577),
      },
    );

    const response = await uploadPhoto(request, routeParams());

    expect(response.status).toBe(413);
    expect(uploadStream.abort).toHaveBeenCalledOnce();
  });

  it("serves only the requesting worker's photo within the assigned project", async () => {
    const bytes = Buffer.from("photo");
    mocks.findPhoto.mockResolvedValue({
      length: bytes.length,
      metadata: { contentType: "image/jpeg" },
    });
    mocks.openDownload.mockReturnValue(Readable.from([bytes]));
    const request = new Request(
      `http://localhost/api/v1/projects/${projectId}/production-reports/photos/${photoId}`,
    );

    const response = await downloadPhoto(request, {
      params: Promise.resolve({ id: projectId, photoId }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/jpeg");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
    expect(mocks.requireProjectAccess.mock.calls[0].slice(0, 2)).toEqual([
      projectId,
      ["worker", "supervisor"],
    ]);
    expect(mocks.findPhoto).toHaveBeenCalledWith({
      photoId: expect.objectContaining({ _bsontype: "ObjectId" }),
      projectId,
      submittedByUserId: workerProfileId,
    });
  });
});
