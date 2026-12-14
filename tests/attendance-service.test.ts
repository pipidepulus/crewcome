import { expect, test, vi } from "vitest";
import {
  changeDailyAttendance,
  type AttendanceDataAccess,
  type AtomicTransactionRunner,
  type DailyAttendanceMutationInput,
  type DailyAttendanceRecord,
  type SaveAttendanceRecordInput,
} from "../src/services/attendance-service";

const hour = 3_600_000;
const projectId = "project-1";
const companyId = "company-1";
const recordId = "attendance-1";
const workerProfileId = "worker-profile-1";
const supervisorProfileId = "supervisor-profile-1";
const supervisorClerkId = "clerk-supervisor-1";
const workPackageId = "work-package-1";
const updatedAt = new Date("2026-11-05T18:00:00.000Z");

function makeRunner(): AtomicTransactionRunner {
  return async <T>(fn: () => Promise<T>) => fn();
}

function makeRecord(
  overrides: Partial<DailyAttendanceRecord> = {},
): DailyAttendanceRecord {
  return {
    recordId,
    projectId,
    workerId: workerProfileId,
    workDate: "2026-11-05",
    approvedHours: 0,
    allocatedPackageHours: [],
    unallocatedHours: 0,
    reviewStatus: "pending",
    updatedAt,
    attendanceAuditTrail: [],
    hasLaborCostConsolidation: false,
    ...overrides,
  };
}

function makeServices(overrides: {
  record?: DailyAttendanceRecord | null;
  project?: { companyId: string; supervisorId: string } | null;
  packageIds?: string[];
} = {}) {
  const record =
    overrides.record === undefined ? makeRecord() : overrides.record;
  const project =
    overrides.project === undefined
      ? { companyId, supervisorId: supervisorProfileId }
      : overrides.project;
  const packageIds = overrides.packageIds ?? [workPackageId, "work-package-2"];
  const saveCalls: SaveAttendanceRecordInput[] = [];

  const dataAccess: AttendanceDataAccess = {
    getAttendanceRecord: vi.fn(async () => record),
    getProject: vi.fn(async () => project),
    hasProjectWorkPackages: vi.fn(async (_id: string, ids: string[]) =>
      ids.every((id) => packageIds.includes(id)),
    ),
    saveAttendanceRecord: vi.fn(async (change) => {
      saveCalls.push(change);
      if (!record) return null;
      return {
        ...record,
        approvedHours: change.approvedHours,
        approvedBy: change.approvedBy ?? record.approvedBy,
        approvedAt: change.approvedAt ?? record.approvedAt,
        allocatedPackageHours: change.allocatedPackageHours,
        unallocatedHours: change.unallocatedHours,
        reviewStatus: change.reviewStatus,
        attendanceAuditTrail: [
          ...(record.attendanceAuditTrail ?? []),
          change.auditEntry,
        ],
        updatedAt: new Date("2026-11-05T18:01:00.000Z"),
      };
    }),
  };

  return { dataAccess, saveCalls };
}

function makeInput(
  change: DailyAttendanceMutationInput["change"] = {
    kind: "approval",
    approvedHours: 8 * hour,
  },
): DailyAttendanceMutationInput {
  return {
    projectId,
    companyId,
    attendanceRecordId: recordId,
    actorId: supervisorClerkId,
    actorProfileId: supervisorProfileId,
    approverRole: "supervisor",
    expectedUpdatedAt: updatedAt,
    reason: "Verified against the site log",
    change,
  };
}

test("prevents a supervisor from reviewing their own record by profile identity", async () => {
  const { dataAccess, saveCalls } = makeServices({
    record: makeRecord({ workerId: supervisorProfileId }),
  });

  const result = await changeDailyAttendance(
    makeInput(),
    makeRunner(),
    dataAccess,
  );

  expect(result).toMatchObject({
    success: false,
    code: "forbidden",
  });
  expect(saveCalls).toHaveLength(0);
});

test("requires the supervisor profile to remain assigned to the project", async () => {
  const { dataAccess, saveCalls } = makeServices({
    project: { companyId, supervisorId: "another-supervisor-profile" },
  });

  const result = await changeDailyAttendance(
    makeInput(),
    makeRunner(),
    dataAccess,
  );

  expect(result).toMatchObject({
    success: false,
    code: "forbidden",
  });
  expect(saveCalls).toHaveLength(0);
});

test("persists approval actor, reason, and complete previous and updated balances", async () => {
  const { dataAccess, saveCalls } = makeServices();

  const result = await changeDailyAttendance(
    makeInput(),
    makeRunner(),
    dataAccess,
  );

  expect(result.success).toBe(true);
  expect(saveCalls[0]).toMatchObject({
    approvedHours: 8 * hour,
    approvedBy: supervisorClerkId,
    reviewStatus: "approved",
    auditEntry: {
      action: "approved",
      actorId: supervisorClerkId,
      actorProfileId: supervisorProfileId,
      at: expect.any(Date),
      reason: "Verified against the site log",
      previous: {
        reviewStatus: "pending",
        approvedHours: 0,
        allocatedPackageHours: [],
        unallocatedHours: 0,
      },
      updated: {
        reviewStatus: "approved",
        approvedHours: 8 * hour,
        allocatedPackageHours: [],
        unallocatedHours: 8 * hour,
      },
    },
  });
});

test("requires allocation corrections in the same operation before reducing below allocated time", async () => {
  const { dataAccess, saveCalls } = makeServices({
    record: makeRecord({
      approvedHours: 8 * hour,
      allocatedPackageHours: [
        { workPackageId, durationMs: 7 * hour },
      ],
      unallocatedHours: hour,
      reviewStatus: "approved",
    }),
  });

  const result = await changeDailyAttendance(
    makeInput({ kind: "approval", approvedHours: 6 * hour }),
    makeRunner(),
    dataAccess,
  );

  expect(result).toMatchObject({
    success: false,
    code: "invalid",
  });
  expect(saveCalls).toHaveLength(0);
});

test("persists explicit allocation corrections and the reconciled balance", async () => {
  const { dataAccess, saveCalls } = makeServices({
    record: makeRecord({
      approvedHours: 8 * hour,
      allocatedPackageHours: [
        { workPackageId, durationMs: 7 * hour },
      ],
      unallocatedHours: hour,
      reviewStatus: "approved",
    }),
  });

  const result = await changeDailyAttendance(
    makeInput({
      kind: "approval",
      approvedHours: 6 * hour,
      allocations: [{ workPackageId, durationMs: 5 * hour }],
    }),
    makeRunner(),
    dataAccess,
  );

  expect(result.success).toBe(true);
  expect(saveCalls[0]).toMatchObject({
    approvedHours: 6 * hour,
    allocatedPackageHours: [{ workPackageId, durationMs: 5 * hour }],
    unallocatedHours: hour,
    auditEntry: {
      action: "adjusted",
      reason: "Verified against the site log",
      previous: {
        approvedHours: 8 * hour,
        allocatedPackageHours: [{ workPackageId, durationMs: 7 * hour }],
        unallocatedHours: hour,
      },
      updated: {
        approvedHours: 6 * hour,
        allocatedPackageHours: [{ workPackageId, durationMs: 5 * hour }],
        unallocatedHours: hour,
      },
    },
  });
});

test("records allocation history without changing approval attribution", async () => {
  const { dataAccess, saveCalls } = makeServices({
    record: makeRecord({
      approvedHours: 8 * hour,
      allocatedPackageHours: [
        { workPackageId, durationMs: 6 * hour },
      ],
      unallocatedHours: 2 * hour,
      reviewStatus: "approved",
    }),
  });

  const result = await changeDailyAttendance(
    makeInput({
      kind: "allocation",
      allocations: [
        { workPackageId, durationMs: 4 * hour },
        { workPackageId: "work-package-2", durationMs: 2 * hour },
      ],
    }),
    makeRunner(),
    dataAccess,
  );

  expect(result.success).toBe(true);
  expect(saveCalls[0]).not.toHaveProperty("approvedBy");
  expect(saveCalls[0]).not.toHaveProperty("approvedAt");
  expect(saveCalls[0]).toMatchObject({
    approvedHours: 8 * hour,
    unallocatedHours: 2 * hour,
    auditEntry: {
      action: "allocated",
      actorId: supervisorClerkId,
      reason: "Verified against the site log",
      previous: {
        approvedHours: 8 * hour,
        allocatedPackageHours: [{ workPackageId, durationMs: 6 * hour }],
        unallocatedHours: 2 * hour,
      },
      updated: {
        approvedHours: 8 * hour,
        allocatedPackageHours: [
          { workPackageId, durationMs: 4 * hour },
          { workPackageId: "work-package-2", durationMs: 2 * hour },
        ],
        unallocatedHours: 2 * hour,
      },
    },
  });
});

test("rejects a stale attendance version without saving", async () => {
  const { dataAccess, saveCalls } = makeServices();

  const result = await changeDailyAttendance(
    { ...makeInput(), expectedUpdatedAt: new Date(updatedAt.getTime() - 1) },
    makeRunner(),
    dataAccess,
  );

  expect(result).toMatchObject({
    success: false,
    code: "conflict",
  });
  expect(saveCalls).toHaveLength(0);
});

test("persists rejection as a reasoned audit state transition", async () => {
  const { dataAccess, saveCalls } = makeServices();

  const result = await changeDailyAttendance(
    makeInput({ kind: "rejection" }),
    makeRunner(),
    dataAccess,
  );

  expect(result.success).toBe(true);
  expect(saveCalls[0]).toMatchObject({
    reviewStatus: "rejected",
    auditEntry: {
      action: "rejected",
      actorId: supervisorClerkId,
      actorProfileId: supervisorProfileId,
      reason: "Verified against the site log",
      previous: { reviewStatus: "pending" },
      updated: { reviewStatus: "rejected" },
    },
  });
});

test("marks an existing labor-cost consolidation for review atomically", async () => {
  const { dataAccess, saveCalls } = makeServices({
    record: makeRecord({
      approvedHours: 8 * hour,
      allocatedPackageHours: [{ workPackageId, durationMs: 8 * hour }],
      reviewStatus: "approved",
      hasLaborCostConsolidation: true,
    }),
  });

  const result = await changeDailyAttendance(
    makeInput({
      kind: "allocation",
      allocations: [{ workPackageId, durationMs: 7 * hour }],
    }),
    makeRunner(),
    dataAccess,
  );

  expect(result.success).toBe(true);
  expect(saveCalls[0].invalidateLaborCostConsolidation).toBe(true);
});

test("applies a single shift's supervisor-approved hours to its attribution", async () => {
  const record = {
    ...makeRecord(),
    shiftLaborAttributions: [
      {
        shiftId: "shift-1",
        approvedHoursMs: 0,
        workerType: "general_laborer" as const,
        rateUsd: 24,
        rateEffectiveAt: new Date("2026-01-01T00:00:00.000Z"),
        shiftStartedAt: new Date("2026-11-05T08:00:00.000Z"),
      },
    ],
  };
  const { dataAccess, saveCalls } = makeServices({ record });

  const result = await changeDailyAttendance(
    makeInput(),
    makeRunner(),
    dataAccess,
  );

  expect(result.success).toBe(true);
  expect(saveCalls[0]).toMatchObject({
    shiftLaborAttributions: [
      { shiftId: "shift-1", approvedHoursMs: 8 * hour },
    ],
    auditEntry: {
      previous: {
        shiftApprovedHours: [
          { shiftId: "shift-1", approvedHoursMs: 0 },
        ],
      },
      updated: {
        shiftApprovedHours: [
          { shiftId: "shift-1", approvedHoursMs: 8 * hour },
        ],
      },
    },
  });
});

test("requires explicit, exact per-shift approval for multiple shifts", async () => {
  const record = {
    ...makeRecord(),
    shiftLaborAttributions: [
      {
        shiftId: "shift-1",
        approvedHoursMs: 0,
        workerType: "general_laborer" as const,
        rateUsd: 24,
        rateEffectiveAt: new Date("2026-01-01T00:00:00.000Z"),
        shiftStartedAt: new Date("2026-11-05T08:00:00.000Z"),
      },
      {
        shiftId: "shift-2",
        approvedHoursMs: 0,
        workerType: "general_laborer" as const,
        rateUsd: 26,
        rateEffectiveAt: new Date("2026-01-01T00:00:00.000Z"),
        shiftStartedAt: new Date("2026-11-05T13:00:00.000Z"),
      },
    ],
  };
  const { dataAccess, saveCalls } = makeServices({ record });
  const change = {
    kind: "approval" as const,
    approvedHours: 8 * hour,
    shiftApprovedHours: [
      { shiftId: "shift-1", approvedHoursMs: 5 * hour },
      { shiftId: "shift-2", approvedHoursMs: 3 * hour },
    ],
  };

  const result = await changeDailyAttendance(
    makeInput(change),
    makeRunner(),
    dataAccess,
  );

  expect(result.success).toBe(true);
  expect(saveCalls[0]).toMatchObject({
    shiftLaborAttributions: [
      { shiftId: "shift-1", approvedHoursMs: 5 * hour },
      { shiftId: "shift-2", approvedHoursMs: 3 * hour },
    ],
  });
});

test("rejects per-shift approval whose sum differs from the daily approval", async () => {
  const record = {
    ...makeRecord(),
    shiftLaborAttributions: [
      {
        shiftId: "shift-1",
        approvedHoursMs: 0,
        workerType: "general_laborer" as const,
        rateUsd: 24,
        rateEffectiveAt: new Date("2026-01-01T00:00:00.000Z"),
        shiftStartedAt: new Date("2026-11-05T08:00:00.000Z"),
      },
      {
        shiftId: "shift-2",
        approvedHoursMs: 0,
        workerType: "general_laborer" as const,
        rateUsd: 26,
        rateEffectiveAt: new Date("2026-01-01T00:00:00.000Z"),
        shiftStartedAt: new Date("2026-11-05T13:00:00.000Z"),
      },
    ],
  };
  const { dataAccess, saveCalls } = makeServices({ record });
  const change = {
    kind: "approval" as const,
    approvedHours: 8 * hour,
    shiftApprovedHours: [
      { shiftId: "shift-1", approvedHoursMs: 5 * hour },
      { shiftId: "shift-2", approvedHoursMs: 2 * hour },
    ],
  };

  const result = await changeDailyAttendance(
    makeInput(change),
    makeRunner(),
    dataAccess,
  );

  expect(result).toMatchObject({ success: false, code: "invalid" });
  expect(saveCalls).toHaveLength(0);
});
