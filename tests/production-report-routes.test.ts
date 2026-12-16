import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireProjectAccess: vi.fn(),
  connectMongo: vi.fn(),
  findProfile: vi.fn(),
  projectFindOne: vi.fn(),
  workPackageFindOne: vi.fn(),
  productionReportCreate: vi.fn(),
  productionReportFind: vi.fn(),
  productionReportFindOne: vi.fn(),
  productionReportFindOneAndUpdate: vi.fn(),
  findReportPhoto: vi.fn(),
  withProductionPhotoLock: vi.fn(),
  repository: {},
}));

vi.mock("../src/lib/project-auth", () => ({
  requireProjectAccess: mocks.requireProjectAccess,
}));

vi.mock("../src/lib/project-access-repository", () => ({
  projectAccessRepository: {
    ...mocks.repository,
    findProfile: mocks.findProfile,
  },
}));

vi.mock("../src/lib/connect-mongodb", () => ({
  default: mocks.connectMongo,
}));

vi.mock("../src/lib/models/project", () => ({
  Project: { findOne: mocks.projectFindOne },
}));

vi.mock("../src/lib/models/work-package", () => ({
  WorkPackage: { findOne: mocks.workPackageFindOne },
}));

vi.mock("../src/lib/models/production-report", () => ({
  ProductionReport: {
    create: mocks.productionReportCreate,
    find: mocks.productionReportFind,
    findOne: mocks.productionReportFindOne,
    findOneAndUpdate: mocks.productionReportFindOneAndUpdate,
  },
}));

vi.mock("../src/lib/production-report-photo-storage", () => ({
  findProductionReportPhoto: mocks.findReportPhoto,
  MAX_PRODUCTION_REPORT_PHOTO_BYTES: 1_048_576,
}));

vi.mock("../src/lib/production-report-photo-cleanup", () => ({
  withProductionPhotoLock: mocks.withProductionPhotoLock,
}));

import {
  GET,
  POST,
} from "../src/app/api/v1/projects/[id]/production-reports/route";
import { PATCH } from "../src/app/api/v1/projects/[id]/production-reports/[reportId]/route";

const projectId = "project_1";
const packageId = "cccccccccccccccccccccccc";
const reportId = "dddddddddddddddddddddddd";
const projectPolygon = {
  type: "Polygon" as const,
  coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]],
};
const subZonePolygon = {
  type: "Polygon" as const,
  coordinates: [[[2, 2], [8, 2], [8, 8], [2, 8], [2, 2]]],
};
const project = {
  _id: projectId,
  companyId: "company_1",
  geofence: projectPolygon,
  gpsAccuracyThresholdMeters: 50,
  subZones: [{ zoneId: "zone_a", geometry: subZonePolygon }],
};
const workPackage = {
  _id: packageId,
  projectId,
  unit: "SF",
  subZoneId: "zone_a",
};
const workerProfile = {
  id: "worker_profile",
  companyId: "company_1",
  clerkUserId: "clerk_worker",
};
const supervisorProfile = {
  id: "supervisor_profile",
  companyId: "company_1",
  clerkUserId: "clerk_supervisor",
};

function leanResult(value: unknown) {
  return { lean: vi.fn().mockResolvedValue(value) };
}

function listQuery(value: unknown[]) {
  return {
    sort: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(value),
  };
}

function jsonRequest(method: string, value: unknown, search = ""): Request {
  return new Request(
    `http://localhost/api/v1/projects/${projectId}/production-reports${search}`,
    {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(value),
    },
  );
}

function routeParams() {
  return { params: Promise.resolve({ id: projectId }) };
}

const baseReportInput = {
  workPackageId: packageId,
  workDate: "2026-04-05",
  completedQuantity: 12.5,
  gps: {
    lat: 5,
    lng: 5,
    accuracyMeters: 20,
    deviceCapturedAt: "2026-04-05T10:15:00.000Z",
  },
};
const clientSubmissionId = "22222222-2222-4222-8222-222222222222";

function existingSubmission(overrides: Record<string, unknown> = {}) {
  return {
    _id: reportId,
    projectId,
    submittedByUserId: workerProfile.id,
    clientSubmissionId,
    workPackageId: packageId,
    workDate: baseReportInput.workDate,
    completedQuantity: baseReportInput.completedQuantity,
    gps: {
      lat: baseReportInput.gps.lat,
      lng: baseReportInput.gps.lng,
      accuracyMeters: baseReportInput.gps.accuracyMeters,
      deviceCapturedAt: new Date(baseReportInput.gps.deviceCapturedAt),
    },
    ...overrides,
  };
}

describe("production report routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireProjectAccess.mockResolvedValue({
      userId: "clerk_worker",
      companyId: "company_1",
      projectId,
      role: "worker",
    });
    mocks.connectMongo.mockResolvedValue(undefined);
    mocks.findProfile.mockResolvedValue(workerProfile);
    mocks.projectFindOne.mockReturnValue(leanResult(project));
    mocks.workPackageFindOne.mockReturnValue(leanResult(workPackage));
    mocks.productionReportCreate.mockImplementation(async (input) => {
      if (Array.isArray(input)) return input.map((item) => ({ _id: reportId, ...item }));
      return { _id: reportId, ...input };
    });
    mocks.withProductionPhotoLock.mockImplementation(async (operation) =>
      operation({}),
    );
    mocks.productionReportFind.mockReturnValue(listQuery([]));
    mocks.findReportPhoto.mockResolvedValue({ length: 512 });
    mocks.productionReportFindOne.mockReturnValue(
      leanResult({
        _id: reportId,
        projectId,
        completedQuantity: 12.5,
        gps: { lat: 5, lng: 5 },
        supervisorValidation: { status: "pending" },
      }),
    );
    mocks.productionReportFindOneAndUpdate.mockReturnValue(
      leanResult({
        _id: reportId,
        projectId,
        completedQuantity: 12.5,
        gps: { lat: 5, lng: 5 },
        supervisorValidation: {
          status: "validated",
          bySupervisorId: supervisorProfile.id,
          adjustedQuantity: 10,
        },
      }),
    );
  });

  it("creates a project-scoped report with server-derived unit, zone, and pending review", async () => {
    const response = await POST(
      jsonRequest("POST", {
        ...baseReportInput,
      }),
      routeParams(),
    );

    expect(response.status).toBe(201);
    expect(mocks.requireProjectAccess).toHaveBeenCalledWith(
      projectId,
      ["worker"],
      expect.any(Object),
    );
    expect(mocks.workPackageFindOne).toHaveBeenCalledWith({
      _id: packageId,
      projectId,
    });

    expect(mocks.productionReportCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId,
        workPackageId: packageId,
        submittedByUserId: workerProfile.id,
        workDate: "2026-04-05",
        completedQuantity: 12.5,
        unit: "SF",
        matchedZoneId: "zone_a",
        geofenceStatus: "VERIFIED_IN_ZONE",
        geofenceFlags: [],
        supervisorValidation: { status: "pending" },
        gps: expect.objectContaining({
          lat: 5,
          lng: 5,
          accuracyMeters: 20,
          deviceCapturedAt: new Date("2026-04-05T10:15:00.000Z"),
          serverReceivedAt: expect.any(Date),
        }),
      }),
    );
  });

  it("accepts a stable client submission ID for offline-safe retries", async () => {
    mocks.productionReportFindOne.mockReturnValue(leanResult(null));

    const response = await POST(
      jsonRequest("POST", {
        ...baseReportInput,
        clientSubmissionId,
      }),
      routeParams(),
    );

    expect(response.status).toBe(201);
    expect(mocks.productionReportCreate).toHaveBeenCalledWith(
      expect.objectContaining({ clientSubmissionId }),
    );
  });

  it("attaches only a worker-owned project photo to a production report", async () => {
    const photoId = "eeeeeeeeeeeeeeeeeeeeeeee";
    mocks.productionReportFindOne.mockReturnValue(leanResult(null));

    const response = await POST(
      jsonRequest("POST", {
        ...baseReportInput,
        clientSubmissionId,
        photoId,
      }),
      routeParams(),
    );

    expect(response.status).toBe(201);
    expect(mocks.findReportPhoto).toHaveBeenCalledWith({
      photoId: expect.objectContaining({ _bsontype: "ObjectId" }),
      projectId,
      submittedByUserId: workerProfile.id,
    });
    expect(mocks.productionReportCreate).toHaveBeenCalledWith(
      [expect.objectContaining({ photoId })],
      { session: expect.any(Object) },
    );
  });

  it("rejects a photo that is unavailable to the submitting worker", async () => {
    mocks.productionReportFindOne.mockReturnValue(leanResult(null));
    mocks.findReportPhoto.mockResolvedValue(null);

    const response = await POST(
      jsonRequest("POST", {
        ...baseReportInput,
        clientSubmissionId,
        photoId: "eeeeeeeeeeeeeeeeeeeeeeee",
      }),
      routeParams(),
    );

    expect(response.status).toBe(404);
    expect(mocks.productionReportCreate).not.toHaveBeenCalled();
  });

  it("rejects a photo removed between initial validation and report creation", async () => {
    mocks.findReportPhoto.mockResolvedValueOnce({ length: 512 }).mockResolvedValueOnce(null);

    const response = await POST(
      jsonRequest("POST", { ...baseReportInput, photoId: "eeeeeeeeeeeeeeeeeeeeeeee" }),
      routeParams(),
    );

    expect(response.status).toBe(404);
    expect(mocks.productionReportCreate).not.toHaveBeenCalled();
  });

  it("rejects a new report with an external photo URL", async () => {
    const response = await POST(
      jsonRequest("POST", {
        ...baseReportInput,
        photoUrl: "https://photos.example.test/report.jpg",
      }),
      routeParams(),
    );

    expect(response.status).toBe(400);
    expect(mocks.productionReportCreate).not.toHaveBeenCalled();
  });

  it("still accepts an exact retry of an existing report with an external photo URL", async () => {
    const photoUrl = "https://photos.example.test/report.jpg";
    mocks.productionReportFindOne.mockReturnValue(
      leanResult(existingSubmission({ photoUrl })),
    );
    const response = await POST(
      jsonRequest("POST", { ...baseReportInput, clientSubmissionId, photoUrl }),
      routeParams(),
    );
    expect(response.status).toBe(200);
    expect(mocks.productionReportCreate).not.toHaveBeenCalled();
  });

  it("returns an existing report for an exact retry without creating a duplicate", async () => {
    mocks.productionReportFindOne.mockReturnValue(
      leanResult(existingSubmission()),
    );

    const response = await POST(
      jsonRequest("POST", {
        ...baseReportInput,
        clientSubmissionId,
      }),
      routeParams(),
    );

    expect(response.status).toBe(200);
    expect(mocks.productionReportFindOne).toHaveBeenCalledWith({
      projectId,
      submittedByUserId: workerProfile.id,
      clientSubmissionId,
    });
    expect(mocks.productionReportCreate).not.toHaveBeenCalled();
  });

  it("rejects reuse of a client submission ID with different report data", async () => {
    mocks.productionReportFindOne.mockReturnValue(
      leanResult(existingSubmission()),
    );

    const response = await POST(
      jsonRequest("POST", {
        ...baseReportInput,
        clientSubmissionId,
        completedQuantity: 13,
      }),
      routeParams(),
    );

    expect(response.status).toBe(409);
    expect(mocks.productionReportCreate).not.toHaveBeenCalled();
  });

  it("accepts and records low-accuracy and outside-perimeter flags together", async () => {
    const response = await POST(
      jsonRequest("POST", {
        ...baseReportInput,
        gps: {
          ...baseReportInput.gps,
          lat: 15,
          lng: 15,
          accuracyMeters: 80,
        },
      }),
      routeParams(),
    );

    expect(response.status).toBe(201);
    expect(mocks.productionReportCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        geofenceStatus: "LOW_GPS_ACCURACY",
        geofenceFlags: ["LOW_GPS_ACCURACY", "OUTSIDE_PERIMETER"],
        gps: expect.objectContaining({ lat: 15, lng: 15, accuracyMeters: 80 }),
      }),
    );
  });

  it("rejects client-supplied identity fields and inline image data", async () => {
    const response = await POST(
      jsonRequest("POST", {
        ...baseReportInput,
        projectId: "another_project",
        submittedByUserId: "another_user",
        unit: "CY",
        photoUrl: "data:image/jpeg;base64,AAAA",
      }),
      routeParams(),
    );

    expect(response.status).toBe(400);
    expect(mocks.productionReportCreate).not.toHaveBeenCalled();
  });

  it("limits worker report listings to that worker and supports date/status filters", async () => {
    const response = await GET(
      new Request(
        `http://localhost/api/v1/projects/${projectId}/production-reports?workDate=2026-04-05&status=pending&limit=5`,
      ),
      routeParams(),
    );

    expect(response.status).toBe(200);
    expect(mocks.requireProjectAccess).toHaveBeenCalledWith(
      projectId,
      ["worker", "supervisor"],
      expect.any(Object),
    );
    expect(mocks.productionReportFind).toHaveBeenCalledWith({
      projectId,
      submittedByUserId: workerProfile.id,
      workDate: "2026-04-05",
      "supervisorValidation.status": "pending",
    });
  });

  it("lets an assigned supervisor review without overwriting submitted quantity or GPS", async () => {
    mocks.requireProjectAccess.mockResolvedValue({
      userId: "clerk_supervisor",
      companyId: "company_1",
      projectId,
      role: "supervisor",
    });
    mocks.findProfile.mockResolvedValue(supervisorProfile);

    const response = await PATCH(
      jsonRequest("PATCH", { status: "validated", adjustedQuantity: 10 }),
      { params: Promise.resolve({ id: projectId, reportId }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.requireProjectAccess).toHaveBeenCalledWith(
      projectId,
      ["supervisor"],
      expect.any(Object),
    );
    expect(mocks.productionReportFindOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: reportId,
        projectId,
        "supervisorValidation.status": "pending",
      },
      {
        $set: {
          supervisorValidation: expect.objectContaining({
            status: "validated",
            bySupervisorId: supervisorProfile.id,
            adjustedQuantity: 10,
            validatedAt: expect.any(Date),
          }),
        },
      },
      { new: true, runValidators: true },
    );
  });

  it("returns a conflict when another review wins the pending transition", async () => {
    mocks.requireProjectAccess.mockResolvedValue({
      userId: "clerk_supervisor",
      companyId: "company_1",
      projectId,
      role: "supervisor",
    });
    mocks.findProfile.mockResolvedValue(supervisorProfile);
    mocks.productionReportFindOneAndUpdate.mockReturnValue(leanResult(null));

    const response = await PATCH(
      jsonRequest("PATCH", { status: "rejected" }),
      { params: Promise.resolve({ id: projectId, reportId }) },
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Production report has already been reviewed.",
    });
    expect(mocks.productionReportFindOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: reportId,
        projectId,
        "supervisorValidation.status": "pending",
      },
      {
        $set: {
          supervisorValidation: expect.objectContaining({
            status: "rejected",
            bySupervisorId: supervisorProfile.id,
          }),
        },
      },
      { new: true, runValidators: true },
    );
  });
});
