import { expect, test, vi } from "vitest";
import {
  submitAttendancePunch,
  type AttendancePunchDataAccess,
  type AttendancePunchInput,
} from "../src/services/attendance-punch-service";
import type { AtomicTransactionRunner } from "../src/services/attendance-service";
import type { AttendanceShiftSnapshot } from "../src/lib/models/attendance-shift";

const projectId = "project-1";
const companyId = "company-1";
const workerId = "worker-profile-1";
const clerkUserId = "clerk-worker-1";
const shiftId = "shift-1";
const hour = 3_600_000;

const polygon = {
  type: "Polygon" as const,
  coordinates: [
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
      [-1, -1],
    ],
  ],
};

function makeProject(overrides: Partial<
  Awaited<ReturnType<AttendancePunchDataAccess["getProject"]>>
> = {}) {
  return {
    id: projectId,
    companyId,
    geofence: polygon,
    gpsAccuracyThresholdMeters: 50,
    timeZoneHistory: [
      {
        timeZone: "America/Chicago",
        effectiveAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    ],
    laborRateHistory: [
      {
        workerType: "general_laborer" as const,
        rateUsd: 20,
        effectiveAt: new Date("2026-01-01T00:00:00.000Z"),
      },
      {
        workerType: "general_laborer" as const,
        rateUsd: 24,
        effectiveAt: new Date("2026-06-01T00:00:00.000Z"),
      },
    ],
    ...overrides,
  };
}

function makePunch(
  overrides: Partial<AttendancePunchInput> = {},
): AttendancePunchInput {
  return {
    projectId,
    companyId,
    actorId: clerkUserId,
    action: "clock_in",
    shiftId,
    submissionId: "submission-in",
    capturedAt: new Date("2026-05-01T23:00:00.000Z"),
    gps: {
      lat: 0.5,
      lng: 0.5,
      accuracyMeters: 8,
      deviceCapturedAt: new Date("2026-05-01T23:00:00.000Z"),
    },
    ...overrides,
  };
}

function makeShift(overrides: Partial<AttendanceShiftSnapshot> = {}): AttendanceShiftSnapshot {
  const capturedAt = new Date("2026-05-02T03:00:00.000Z");
  return {
    shiftId,
    projectId,
    workerId,
    status: "open",
    timeZone: "America/Chicago",
    timeZoneEffectiveAt: new Date("2026-01-01T00:00:00.000Z"),
    workerType: "general_laborer",
    rateUsd: 20,
    rateEffectiveAt: new Date("2026-01-01T00:00:00.000Z"),
    checkIn: {
      submissionId: "submission-in",
      fingerprint: "check-in-fingerprint",
      capturedAt,
      serverReceivedAt: new Date("2026-05-02T03:01:00.000Z"),
      gps: {
        lat: 0.5,
        lng: 0.5,
        accuracyMeters: 8,
        deviceCapturedAt: capturedAt,
        flags: [],
        status: "VERIFIED_IN_ZONE",
      },
      clockReviewSignals: [],
    },
    dailyPortions: [],
    createdAt: new Date("2026-05-02T03:01:00.000Z"),
    updatedAt: new Date("2026-05-02T03:01:00.000Z"),
    ...overrides,
  };
}

function makeServices(options: {
  project?: ReturnType<typeof makeProject>;
  shift?: AttendanceShiftSnapshot | null;
} = {}) {
  const shifts = new Map<string, AttendanceShiftSnapshot>();
  const existingShift = options.shift ?? null;
  if (existingShift) shifts.set(existingShift.shiftId, existingShift);
  const completed: Parameters<
    AttendancePunchDataAccess["completeShift"]
  >[0][] = [];
  const created: AttendanceShiftSnapshot[] = [];

  const dataAccess: AttendancePunchDataAccess = {
    getProject: vi.fn(async () => options.project ?? makeProject()),
    getWorkerProfile: vi.fn(async () => ({
      id: workerId,
      workerType: "general_laborer" as const,
    })),
    findShift: vi.fn(async (_projectId, _workerId, id) => shifts.get(id) ?? null),
    findShiftBySubmissionId: vi.fn(async (_projectId, _workerId, id) => {
      for (const shift of shifts.values()) {
        if (
          shift.checkIn.submissionId === id ||
          shift.checkOut?.submissionId === id
        ) {
          return shift;
        }
      }
      return null;
    }),
    findOpenShift: vi.fn(async () => {
      for (const shift of shifts.values()) {
        if (shift.status === "open") return shift;
      }
      return null;
    }),
    createShift: vi.fn(async (shift) => {
      created.push(shift);
      shifts.set(shift.shiftId, shift);
      return shift;
    }),
    completeShift: vi.fn(async (input) => {
      completed.push(input);
      const shift = shifts.get(input.shiftId);
      if (!shift) return null;
      const updated: AttendanceShiftSnapshot = {
        ...shift,
        status: input.status,
        checkOut: input.checkOut,
        dailyPortions: input.dailyPortions,
        updatedAt: input.updatedAt,
      };
      shifts.set(updated.shiftId, updated);
      return updated;
    }),
  };

  const runner: AtomicTransactionRunner = async <T>(run: () => Promise<T>) =>
    run();

  return { dataAccess, runner, created, completed };
}

test("snapshots the time zone and rate effective at device check-in time", async () => {
  const { dataAccess, runner, created } = makeServices();

  const result = await submitAttendancePunch(
    makePunch(),
    runner,
    dataAccess,
    { now: () => new Date("2026-07-01T12:00:00.000Z") },
  );

  expect(result).toMatchObject({
    success: true,
    duplicate: false,
    shift: {
      timeZone: "America/Chicago",
      workerType: "general_laborer",
      rateUsd: 20,
      rateEffectiveAt: new Date("2026-01-01T00:00:00.000Z"),
    },
  });
  expect(created).toHaveLength(1);
  expect(created[0].checkIn.serverReceivedAt).toEqual(
    new Date("2026-07-01T12:00:00.000Z"),
  );
});

test("creates pending daily portions for an overnight shift without approving hours", async () => {
  const openShift = makeShift({
    checkIn: {
      ...makeShift().checkIn,
      capturedAt: new Date("2026-05-02T03:00:00.000Z"),
      gps: {
        ...makeShift().checkIn.gps,
        deviceCapturedAt: new Date("2026-05-02T03:00:00.000Z"),
      },
    },
  });
  const { dataAccess, runner, completed } = makeServices({ shift: openShift });

  const result = await submitAttendancePunch(
    makePunch({
      action: "clock_out",
      submissionId: "submission-out",
      capturedAt: new Date("2026-05-02T07:00:00.000Z"),
      gps: {
        lat: 0.5,
        lng: 0.5,
        accuracyMeters: 9,
        deviceCapturedAt: new Date("2026-05-02T07:00:00.000Z"),
      },
    }),
    runner,
    dataAccess,
    { now: () => new Date("2026-05-02T07:01:00.000Z") },
  );

  expect(result).toMatchObject({ success: true, shift: { status: "closed" } });
  expect(completed[0].dailyPortions).toEqual([
    { workDate: "2026-05-01", durationMs: 2 * hour, durationMinutes: 120 },
    { workDate: "2026-05-02", durationMs: 2 * hour, durationMinutes: 120 },
  ]);
  expect(completed[0].dailyRecords).toMatchObject([
    {
      workDate: "2026-05-01",
      approvedHours: 0,
      shiftLaborAttribution: {
        shiftId,
        approvedHoursMs: 0,
        workerType: "general_laborer",
        rateUsd: 20,
        rateEffectiveAt: new Date("2026-01-01T00:00:00.000Z"),
        shiftStartedAt: new Date("2026-05-02T03:00:00.000Z"),
      },
    },
    {
      workDate: "2026-05-02",
      approvedHours: 0,
      shiftLaborAttribution: {
        shiftId,
        approvedHoursMs: 0,
        workerType: "general_laborer",
        rateUsd: 20,
        rateEffectiveAt: new Date("2026-01-01T00:00:00.000Z"),
        shiftStartedAt: new Date("2026-05-02T03:00:00.000Z"),
      },
    },
  ]);
});

test.each([5, 10])(
  "records the actual %i-hour shift without applying the planning limit",
  async (hours) => {
    const checkInAt = new Date("2026-05-01T13:00:00.000Z");
    const checkOutAt = new Date(checkInAt.getTime() + hours * hour);
    const originalCheckIn = makeShift().checkIn;
    const openShift = makeShift({
      checkIn: {
        ...originalCheckIn,
        capturedAt: checkInAt,
        gps: {
          ...originalCheckIn.gps,
          deviceCapturedAt: checkInAt,
        },
      },
    });
    const { dataAccess, runner, completed } = makeServices({
      shift: openShift,
    });

    const result = await submitAttendancePunch(
      makePunch({
        action: "clock_out",
        shiftId,
        submissionId: "submission-out",
        capturedAt: checkOutAt,
        gps: {
          lat: 0.5,
          lng: 0.5,
          accuracyMeters: 8,
          deviceCapturedAt: checkOutAt,
        },
      }),
      runner,
      dataAccess,
      { now: () => new Date(checkOutAt.getTime() + 60_000) },
    );

    expect(result).toMatchObject({
      success: true,
      shift: {
        checkIn: { capturedAt: checkInAt },
        checkOut: { capturedAt: checkOutAt },
      },
    });
    expect(completed[0].dailyPortions).toEqual([
      {
        workDate: "2026-05-01",
        durationMs: hours * hour,
        durationMinutes: hours * 60,
      },
    ]);
    expect(completed[0].dailyRecords[0]).toMatchObject({
      workDate: "2026-05-01",
      approvedHours: 0,
    });
    expect(completed[0].existingShift.checkIn).toEqual(openShift.checkIn);
  },
);

test("returns the same stored shift for an exact retry", async () => {
  const { dataAccess, runner, created } = makeServices();
  const input = makePunch();

  const first = await submitAttendancePunch(input, runner, dataAccess, {
    now: () => new Date("2026-05-02T03:01:00.000Z"),
  });
  const retry = await submitAttendancePunch(input, runner, dataAccess, {
    now: () => new Date("2026-05-02T03:02:00.000Z"),
  });

  expect(first).toMatchObject({ success: true, duplicate: false });
  expect(retry).toMatchObject({ success: true, duplicate: true });
  expect(created).toHaveLength(1);
});

test("keeps an inverted checkout for review and never creates negative daily hours", async () => {
  const openShift = makeShift();
  const { dataAccess, runner, completed } = makeServices({ shift: openShift });

  const result = await submitAttendancePunch(
    makePunch({
      action: "clock_out",
      submissionId: "submission-out",
      capturedAt: new Date("2026-05-02T02:00:00.000Z"),
      gps: {
        lat: 0.5,
        lng: 0.5,
        accuracyMeters: 9,
        deviceCapturedAt: new Date("2026-05-02T02:00:00.000Z"),
      },
    }),
    runner,
    dataAccess,
    { now: () => new Date("2026-05-02T02:01:00.000Z") },
  );

  expect(result).toMatchObject({
    success: true,
    shift: { status: "needs_review" },
  });
  expect(completed[0].dailyPortions).toEqual([]);
  expect(completed[0].checkOut.clockReviewSignals).toContainEqual(
    expect.objectContaining({ type: "CHECKOUT_BEFORE_CHECKIN" }),
  );
});

test("does not invent a time zone when no history entry covers check-in", async () => {
  const { dataAccess, runner, created } = makeServices({
    project: makeProject({
      timeZoneHistory: [
        {
          timeZone: "America/Chicago",
          effectiveAt: new Date("2027-01-01T00:00:00.000Z"),
        },
      ],
    }),
  });

  const result = await submitAttendancePunch(
    makePunch(),
    runner,
    dataAccess,
    { now: () => new Date("2026-07-01T12:00:00.000Z") },
  );

  expect(result).toMatchObject({
    success: true,
    shift: { status: "open" },
  });
  if (result.success) expect(result.shift).not.toHaveProperty("timeZone");
  expect(created[0].checkIn.clockReviewSignals).toContainEqual(
    expect.objectContaining({ type: "TIME_ZONE_UNRESOLVED" }),
  );
});
