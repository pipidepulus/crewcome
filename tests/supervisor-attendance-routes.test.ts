import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireProjectAccess: vi.fn(),
  requireProjectProfileId: vi.fn(),
  connectMongo: vi.fn(),
  projectFindOne: vi.fn(),
  attendanceFind: vi.fn(),
  attendanceFindOne: vi.fn(),
  attendanceFindOneAndUpdate: vi.fn(),
  attendanceShiftFind: vi.fn(),
  workPackageFind: vi.fn(),
  startSession: vi.fn(),
  withTransaction: vi.fn(),
  endSession: vi.fn(),
  repository: {},
}));

vi.mock("../src/lib/project-auth", () => ({
  requireProjectAccess: mocks.requireProjectAccess,
}));

vi.mock("../src/lib/project-access-repository", () => ({
  projectAccessRepository: mocks.repository,
}));

vi.mock("../src/lib/production-report-api", () => ({
  requireProjectProfileId: mocks.requireProjectProfileId,
}));

vi.mock("../src/lib/connect-mongodb", () => ({
  default: mocks.connectMongo,
}));

vi.mock("../src/lib/models/project", () => ({
  Project: { findOne: mocks.projectFindOne },
}));

vi.mock("../src/lib/models/attendance-record", () => ({
  AttendanceRecord: {
    find: mocks.attendanceFind,
    findOne: mocks.attendanceFindOne,
    findOneAndUpdate: mocks.attendanceFindOneAndUpdate,
  },
}));

vi.mock("../src/lib/models/attendance-shift", () => ({
  AttendanceShift: { find: mocks.attendanceShiftFind },
}));

vi.mock("../src/lib/models/work-package", () => ({
  WorkPackage: { find: mocks.workPackageFind },
}));

vi.mock("mongoose", async (importOriginal) => {
  const actual = await importOriginal<typeof import("mongoose")>();
  return {
    ...actual,
    default: {
      ...actual.default,
      startSession: mocks.startSession,
    },
  };
});

import {
  GET,
} from "../src/app/api/v1/projects/[id]/attendance/route";
import {
  PATCH,
} from "../src/app/api/v1/projects/[id]/attendance/[recordId]/route";

const projectId = "project_1";
const recordId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const workerProfileId = "worker_profile_1";
const supervisorProfileId = "supervisor_profile_1";
const expectedUpdatedAt = "2026-03-08T12:00:00.000Z";
const workPackageId = "bbbbbbbbbbbbbbbbbbbbbbbb";
const project = {
  _id: projectId,
  companyId: "company_1",
  supervisorId: supervisorProfileId,
  assignedWorkerIds: [workerProfileId],
};
const pendingAttendance = {
  _id: recordId,
  projectId,
  workerId: workerProfileId,
  workDate: "2026-03-08",
  approvedHours: 0,
  allocatedPackageHours: [],
  unallocatedHours: 0,
  reviewStatus: "pending",
  rawPunchPreserved: true,
  gpsFlags: [],
  attendanceAuditTrail: [],
  updatedAt: new Date(expectedUpdatedAt),
};

function requestWithJson(value: unknown): Request {
  return new Request(
    `http://localhost/api/v1/projects/${projectId}/attendance/${recordId}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(value),
    },
  );
}

function callPatch(value: unknown) {
  return PATCH(requestWithJson(value), {
    params: Promise.resolve({ id: projectId, recordId }),
  });
}

describe("supervisor attendance routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireProjectAccess.mockResolvedValue({
      userId: "clerk_supervisor_1",
      companyId: "company_1",
      projectId,
      role: "supervisor",
    });
    mocks.requireProjectProfileId.mockResolvedValue(supervisorProfileId);
    mocks.connectMongo.mockResolvedValue(undefined);
    mocks.projectFindOne.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      session: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue(project),
    });
    mocks.attendanceFind.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([pendingAttendance]),
    });
    mocks.attendanceShiftFind.mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([]),
    });
    mocks.attendanceFindOne.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      session: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue(pendingAttendance),
    });
    mocks.workPackageFind.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      session: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([{ _id: workPackageId }]),
    });
    mocks.attendanceFindOneAndUpdate.mockReturnValue({
      lean: vi.fn().mockResolvedValue({
        ...pendingAttendance,
        reviewStatus: "approved",
        approvedHours: 8 * 3_600_000,
      }),
    });
    mocks.withTransaction.mockImplementation(
      async (callback: () => Promise<unknown>) => callback(),
    );
    mocks.startSession.mockResolvedValue({
      withTransaction: mocks.withTransaction,
      endSession: mocks.endSession,
    });
  });

  it("lists only project attendance that is not the supervisor's own record", async () => {
    const response = await GET(
      new Request(
        `http://localhost/api/v1/projects/${projectId}/attendance?workDate=2026-03-08`,
      ),
      { params: Promise.resolve({ id: projectId }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.requireProjectAccess).toHaveBeenCalledWith(
      projectId,
      ["supervisor"],
      mocks.repository,
    );
    expect(mocks.requireProjectProfileId).toHaveBeenCalledWith(
      "clerk_supervisor_1",
      "company_1",
    );
    expect(mocks.attendanceFind).toHaveBeenCalledWith({
      projectId,
      workerId: { $ne: supervisorProfileId },
      workDate: "2026-03-08",
    });
    expect(mocks.attendanceShiftFind).toHaveBeenCalledWith({
      projectId,
      workerId: { $ne: supervisorProfileId },
      status: "needs_review",
    });
    await expect(response.json()).resolves.toMatchObject({
      records: [
        {
          workDate: "2026-03-08",
          reviewStatus: "pending",
          recordedHoursMs: null,
          recordedHoursByShift: [],
        },
      ],
    });
  });

  it("returns punch-derived daily durations below and above the planned limit", async () => {
    const nextAttendance = {
      ...pendingAttendance,
      _id: "cccccccccccccccccccccccc",
      workDate: "2026-03-09",
      updatedAt: new Date("2026-03-09T12:00:00.000Z"),
    };
    mocks.attendanceFind.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([pendingAttendance, nextAttendance]),
    });

    const firstShiftId = "11111111-1111-4111-8111-111111111111";
    const secondShiftId = "22222222-2222-4222-8222-222222222222";
    const shiftRows = [
      {
        shiftId: firstShiftId,
        workerId: workerProfileId,
        dailyPortions: [
          { workDate: "2026-03-08", durationMs: 5 * 3_600_000 },
        ],
      },
      {
        shiftId: secondShiftId,
        workerId: workerProfileId,
        dailyPortions: [
          { workDate: "2026-03-08", durationMs: 1 * 3_600_000 },
          { workDate: "2026-03-09", durationMs: 10 * 3_600_000 },
        ],
      },
      {
        shiftId: "33333333-3333-4333-8333-333333333333",
        workerId: workerProfileId,
        dailyPortions: [
          { workDate: "2026-03-10", durationMs: 2 * 3_600_000 },
        ],
      },
    ];
    mocks.attendanceShiftFind.mockImplementation((filter) => {
      const shifts = filter.status === "needs_review" ? [] : shiftRows;
      return {
        sort: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue(shifts),
      };
    });

    const response = await GET(
      new Request(
        `http://localhost/api/v1/projects/${projectId}/attendance?limit=20`,
      ),
      { params: Promise.resolve({ id: projectId }) },
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.records).toEqual([
      expect.objectContaining({
        workDate: "2026-03-08",
        reviewStatus: "pending",
        recordedHoursMs: 6 * 3_600_000,
        recordedHoursByShift: [
          { shiftId: firstShiftId, durationMs: 5 * 3_600_000 },
          { shiftId: secondShiftId, durationMs: 1 * 3_600_000 },
        ],
      }),
      expect.objectContaining({
        workDate: "2026-03-09",
        reviewStatus: "pending",
        recordedHoursMs: 10 * 3_600_000,
        recordedHoursByShift: [
          { shiftId: secondShiftId, durationMs: 10 * 3_600_000 },
        ],
      }),
    ]);
    expect(mocks.attendanceShiftFind).toHaveBeenCalledWith({
      projectId,
      status: "closed",
      $or: [
        {
          workerId: workerProfileId,
          "dailyPortions.workDate": "2026-03-08",
        },
        {
          workerId: workerProfileId,
          "dailyPortions.workDate": "2026-03-09",
        },
      ],
    });
  });

  it("atomically appends the approval audit and updates the daily balance", async () => {
    const response = await callPatch({
      action: "approval",
      expectedUpdatedAt,
      approvedHoursMs: 8 * 3_600_000,
      reason: "Verified against the site log",
    });

    const [filter, update, options] =
      mocks.attendanceFindOneAndUpdate.mock.calls[0];

    expect(response.status).toBe(200);
    expect(mocks.attendanceFindOne).toHaveBeenCalledWith({
      _id: recordId,
      projectId,
    });
    expect(filter).toEqual({
      _id: recordId,
      projectId,
      updatedAt: new Date(expectedUpdatedAt),
    });
    expect(update.$set).toMatchObject({
      approvedHours: 8 * 3_600_000,
      approvedBy: "clerk_supervisor_1",
      reviewStatus: "approved",
      allocatedPackageHours: [],
      unallocatedHours: 8 * 3_600_000,
    });
    expect(update.$set).not.toHaveProperty("checkIn");
    expect(update.$set).not.toHaveProperty("checkOut");
    expect(update.$set).not.toHaveProperty("gpsFlags");
    expect(mocks.attendanceShiftFind).not.toHaveBeenCalled();
    expect(update.$set.updatedAt.getTime()).toBeGreaterThan(
      new Date(expectedUpdatedAt).getTime(),
    );
    expect(options.timestamps).toBe(false);
    expect(update.$push.attendanceAuditTrail).toMatchObject({
      action: "approved",
      actorId: "clerk_supervisor_1",
      actorProfileId: supervisorProfileId,
      reason: "Verified against the site log",
      previous: { approvedHours: 0, unallocatedHours: 0 },
      updated: {
        approvedHours: 8 * 3_600_000,
        unallocatedHours: 8 * 3_600_000,
      },
    });
    expect(update.$set).not.toHaveProperty("attendanceAuditTrail");
    expect(options.session).toBeTruthy();
    expect(mocks.withTransaction).toHaveBeenCalledOnce();
    expect(mocks.endSession).toHaveBeenCalledOnce();
  });

  it("allows approval of actual hours above the planned daily limit", async () => {
    const response = await callPatch({
      action: "approval",
      expectedUpdatedAt,
      approvedHoursMs: 10 * 3_600_000,
      reason: "Verified against the worker's punches",
    });
    const [, update] = mocks.attendanceFindOneAndUpdate.mock.calls[0];

    expect(response.status).toBe(200);
    expect(update.$set).toMatchObject({
      approvedHours: 10 * 3_600_000,
      unallocatedHours: 10 * 3_600_000,
    });
  });

  it("persists shift-specific approval hours and audit attribution", async () => {
    const shiftId = "11111111-1111-4111-8111-111111111111";
    mocks.attendanceFindOne.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      session: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue({
        ...pendingAttendance,
        shiftLaborAttributions: [
          {
            shiftId,
            approvedHoursMs: 0,
            workerType: "general_laborer",
            rateUsd: 24,
            rateEffectiveAt: new Date("2026-01-01T00:00:00.000Z"),
            shiftStartedAt: new Date("2026-03-08T08:00:00.000Z"),
          },
        ],
      }),
    });

    const response = await callPatch({
      action: "approval",
      expectedUpdatedAt,
      approvedHoursMs: 8 * 3_600_000,
      shiftApprovedHours: [
        { shiftId, approvedHoursMs: 8 * 3_600_000 },
      ],
      reason: "Verified against the site log",
    });
    const [, update] = mocks.attendanceFindOneAndUpdate.mock.calls[0];

    expect(response.status).toBe(200);
    expect(update.$set.shiftLaborAttributions).toMatchObject([
      { shiftId, approvedHoursMs: 8 * 3_600_000 },
    ]);
    expect(update.$push.attendanceAuditTrail).toMatchObject({
      previous: { shiftApprovedHours: [{ shiftId, approvedHoursMs: 0 }] },
      updated: {
        shiftApprovedHours: [
          { shiftId, approvedHoursMs: 8 * 3_600_000 },
        ],
      },
    });
  });

  it("returns a conflict when the attendance record changes before the save", async () => {
    mocks.attendanceFindOneAndUpdate.mockReturnValue({
      lean: vi.fn().mockResolvedValue(null),
    });

    const response = await callPatch({
      action: "approval",
      expectedUpdatedAt,
      approvedHoursMs: 8 * 3_600_000,
      reason: "Verified against the site log",
    });

    expect(response.status).toBe(409);
    expect(mocks.endSession).toHaveBeenCalledOnce();
  });

  it("does not allow a supervisor to review their own attendance record", async () => {
    mocks.attendanceFindOne.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      session: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue({
        ...pendingAttendance,
        workerId: supervisorProfileId,
      }),
    });

    const response = await callPatch({
      action: "approval",
      expectedUpdatedAt,
      approvedHoursMs: 8 * 3_600_000,
      reason: "Verified against the site log",
    });

    expect(response.status).toBe(403);
    expect(mocks.attendanceFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("rejects allocation IDs that do not belong to the assigned project", async () => {
    mocks.attendanceFindOne.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      session: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue({
        ...pendingAttendance,
        reviewStatus: "approved",
        approvedHours: 8 * 3_600_000,
        unallocatedHours: 8 * 3_600_000,
      }),
    });
    mocks.workPackageFind.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      session: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([]),
    });

    const response = await callPatch({
      action: "allocation",
      expectedUpdatedAt,
      allocations: [
        { workPackageId: "cccccccccccccccccccccccc", durationMs: 3_600_000 },
      ],
      reason: "Allocate the approved shift",
    });

    expect(response.status).toBe(400);
    expect(mocks.attendanceFindOneAndUpdate).not.toHaveBeenCalled();
  });
});
