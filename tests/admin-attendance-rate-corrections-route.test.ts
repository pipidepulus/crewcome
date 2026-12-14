import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "../src/lib/auth";

const mocks = vi.hoisted(() => ({
  requireProjectAccess: vi.fn(),
  connectMongo: vi.fn(),
  attendanceFindOne: vi.fn(),
  attendanceFindOneAndUpdate: vi.fn(),
  repository: {},
}));

vi.mock("../src/lib/project-auth", () => ({
  requireProjectAccess: mocks.requireProjectAccess,
}));

vi.mock("../src/lib/project-access-repository", () => ({
  projectAccessRepository: mocks.repository,
}));

vi.mock("../src/lib/connect-mongodb", () => ({
  default: mocks.connectMongo,
}));

vi.mock("../src/lib/models/attendance-record", () => ({
  AttendanceRecord: {
    findOne: mocks.attendanceFindOne,
    findOneAndUpdate: mocks.attendanceFindOneAndUpdate,
  },
}));

import {
  GET,
  PATCH,
} from "../src/app/api/admin/projects/[id]/attendance/[recordId]/rate-corrections/route";

const projectId = "project_1";
const recordId = "eeeeeeeeeeeeeeeeeeeeeeee";
const expectedUpdatedAt = "2026-03-08T09:00:00.000Z";
const now = "2026-03-08T09:30:00.000Z";
const shiftStartedAt = "2026-03-07T07:00:00.000Z";
const previousRateEffectiveAt = "2026-03-06T00:00:00.000Z";
const correctedRateEffectiveAt = "2026-03-07T06:00:00.000Z";
const millisecondsPerHour = 60 * 60 * 1000;

function currentRecord() {
  return {
    _id: recordId,
    projectId,
    updatedAt: new Date(expectedUpdatedAt),
    approvedHours: 8 * millisecondsPerHour,
    rawPunchPreserved: true,
    gpsFlags: [
      {
        lowAccuracy: false,
        outsidePerimeter: false,
        lat: 41.88,
        lng: -87.63,
        accuracyMeters: 8,
        deviceCapturedAt: new Date(shiftStartedAt),
      },
    ],
    shiftLaborAttributions: [
      {
        shiftId: "shift_1",
        approvedHoursMs: 4 * millisecondsPerHour,
        workerType: "general_laborer",
        rateUsd: 24,
        rateEffectiveAt: new Date(previousRateEffectiveAt),
        shiftStartedAt: new Date(shiftStartedAt),
      },
      {
        shiftId: "shift_2",
        approvedHoursMs: 4 * millisecondsPerHour,
        workerType: "concrete_finisher",
        rateUsd: 35,
        rateEffectiveAt: new Date(previousRateEffectiveAt),
        shiftStartedAt: new Date(shiftStartedAt),
      },
    ],
    laborCostConsolidation: {
      status: "confirmed",
      current: {
        totalCostUsd: 236,
        packageCosts: [{ workPackageId: "package_1", costUsd: 236 }],
        unallocatedCostUsd: 0,
      },
      auditTrail: [],
    },
  };
}

function requestWithJson(method: string, value: unknown): Request {
  return new Request(
    `http://localhost/api/admin/projects/${projectId}/attendance/${recordId}/rate-corrections`,
    {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(value),
    },
  );
}

function correctionInput(overrides: Record<string, unknown> = {}) {
  return {
    expectedUpdatedAt,
    shiftId: "shift_1",
    workerType: "concrete_finisher",
    rateUsd: 30.5,
    rateEffectiveAt: correctedRateEffectiveAt,
    reason: "Corrected the shift rate from the signed field record.",
    ...overrides,
  };
}

describe("admin attendance rate correction route", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(now));
    vi.clearAllMocks();
    mocks.requireProjectAccess.mockResolvedValue({
      userId: "clerk_admin_1",
      companyId: "company_1",
      projectId,
      role: "admin",
    });
    mocks.connectMongo.mockResolvedValue(undefined);
    mocks.attendanceFindOne.mockReturnValue({
      lean: vi.fn().mockResolvedValue(currentRecord()),
    });
    mocks.attendanceFindOneAndUpdate.mockReturnValue({
      lean: vi.fn().mockResolvedValue({
        ...currentRecord(),
        updatedAt: new Date(now),
        shiftLaborAttributions: [
          {
            ...currentRecord().shiftLaborAttributions[0],
            workerType: "concrete_finisher",
            rateUsd: 30.5,
            rateEffectiveAt: new Date(correctedRateEffectiveAt),
          },
          currentRecord().shiftLaborAttributions[1],
        ],
        laborCostConsolidation: {
          ...currentRecord().laborCostConsolidation,
          status: "needs_review",
        },
      }),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns shift snapshots only after project-admin authorization", async () => {
    const response = await GET(
      new Request(
        `http://localhost/api/admin/projects/${projectId}/attendance/${recordId}/rate-corrections`,
      ),
      { params: Promise.resolve({ id: projectId, recordId }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.requireProjectAccess).toHaveBeenCalledWith(
      projectId,
      ["admin"],
      mocks.repository,
    );
    expect(mocks.attendanceFindOne).toHaveBeenCalledWith({
      _id: recordId,
      projectId,
    });
    await expect(response.json()).resolves.toMatchObject({
      updatedAt: expectedUpdatedAt,
      laborCostConsolidationStatus: "confirmed",
      shiftLaborAttributions: [
        {
          shiftId: "shift_1",
          workerType: "general_laborer",
          rateUsd: 24,
          rateEffectiveAt: previousRateEffectiveAt,
          shiftStartedAt,
        },
        {
          shiftId: "shift_2",
          workerType: "concrete_finisher",
          rateUsd: 35,
          rateEffectiveAt: previousRateEffectiveAt,
          shiftStartedAt,
        },
      ],
    });
  });

  it("atomically corrects one shift, audits it, and marks its cost split for review", async () => {
    const response = await PATCH(
      requestWithJson("PATCH", correctionInput()),
      { params: Promise.resolve({ id: projectId, recordId }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.requireProjectAccess).toHaveBeenCalledWith(
      projectId,
      ["admin"],
      mocks.repository,
    );

    const [filter, update, options] =
      mocks.attendanceFindOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({
      _id: recordId,
      projectId,
      updatedAt: new Date(expectedUpdatedAt),
      "shiftLaborAttributions.shiftId": "shift_1",
    });
    expect(update.$set).toEqual({
      "shiftLaborAttributions.$[shift].workerType": "concrete_finisher",
      "shiftLaborAttributions.$[shift].rateUsd": 30.5,
      "shiftLaborAttributions.$[shift].rateEffectiveAt": new Date(
        correctedRateEffectiveAt,
      ),
      "laborCostConsolidation.status": "needs_review",
      updatedAt: new Date(now),
    });
    expect(update.$push.laborRateCorrections).toEqual({
      shiftId: "shift_1",
      previous: {
        workerType: "general_laborer",
        rateUsd: 24,
        rateEffectiveAt: new Date(previousRateEffectiveAt),
      },
      updated: {
        workerType: "concrete_finisher",
        rateUsd: 30.5,
        rateEffectiveAt: new Date(correctedRateEffectiveAt),
      },
      byAdminId: "clerk_admin_1",
      at: new Date(now),
      reason: "Corrected the shift rate from the signed field record.",
    });
    expect(options).toEqual({
      new: true,
      runValidators: true,
      arrayFilters: [{ "shift.shiftId": "shift_1" }],
      timestamps: false,
    });
    expect(update.$set).not.toHaveProperty("approvedHours");
    expect(update.$set).not.toHaveProperty("rawPunchPreserved");
    expect(update.$set).not.toHaveProperty("gpsFlags");
    expect(update.$set).not.toHaveProperty("checkIn");
    expect(update.$set).not.toHaveProperty("checkOut");
    expect(update.$set).not.toHaveProperty(
      "shiftLaborAttributions.$[shift].approvedHoursMs",
    );
  });

  it("advances the attendance version when a correction lands in the same millisecond", async () => {
    vi.setSystemTime(new Date(expectedUpdatedAt));

    await PATCH(
      requestWithJson("PATCH", correctionInput()),
      { params: Promise.resolve({ id: projectId, recordId }) },
    );

    const [, update, options] =
      mocks.attendanceFindOneAndUpdate.mock.calls[0];
    expect(update.$set.updatedAt).toBeInstanceOf(Date);
    expect(update.$set.updatedAt.getTime()).toBeGreaterThan(
      new Date(expectedUpdatedAt).getTime(),
    );
    expect(options.timestamps).toBe(false);
  });

  it("rejects a rate effective after shift start without changing the record", async () => {
    const response = await PATCH(
      requestWithJson(
        "PATCH",
        correctionInput({ rateEffectiveAt: "2026-03-07T08:00:00.000Z" }),
      ),
      { params: Promise.resolve({ id: projectId, recordId }) },
    );

    expect(response.status).toBe(400);
    expect(mocks.attendanceFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("rejects a concurrent stale correction without overwriting newer data", async () => {
    mocks.attendanceFindOneAndUpdate.mockReturnValue({
      lean: vi.fn().mockResolvedValue(null),
    });

    const response = await PATCH(
      requestWithJson("PATCH", correctionInput()),
      { params: Promise.resolve({ id: projectId, recordId }) },
    );

    expect(response.status).toBe(409);
    expect(mocks.attendanceFindOneAndUpdate).toHaveBeenCalledOnce();
  });

  it("does not expose rate snapshots when project-admin authorization fails", async () => {
    mocks.requireProjectAccess.mockRejectedValue(
      new AuthorizationError("FORBIDDEN", "Project access is required"),
    );

    const response = await GET(
      new Request(
        `http://localhost/api/admin/projects/${projectId}/attendance/${recordId}/rate-corrections`,
      ),
      { params: Promise.resolve({ id: projectId, recordId }) },
    );

    expect(response.status).toBe(403);
    expect(mocks.attendanceFindOne).not.toHaveBeenCalled();
  });
});
