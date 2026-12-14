import { createHash } from "node:crypto";
import type { ProjectPolygon } from "../lib/models/project";
import type {
  AttendanceClockReviewSignal,
  AttendanceGpsFlag,
  ShiftLaborAttribution,
} from "../lib/models/attendance-record";
import type {
  AttendanceShiftSnapshot,
  ClockReviewSignal,
  RawAttendancePunch,
} from "../lib/models/attendance-shift";
import type { WorkerType } from "../lib/worker-types";
import { validateGpsSubmission } from "../lib/geo-validation";
import {
  splitAttendanceDailyHours,
  type AttendanceDailyPortion,
} from "./attendance-daily-hours";
import type { AtomicTransactionRunner } from "./attendance-service";

const CLOCK_OFFSET_THRESHOLD_MS = 2 * 60_000;

export interface AttendancePunchProject {
  id: string;
  companyId: string;
  geofence: ProjectPolygon;
  gpsAccuracyThresholdMeters: number;
  timeZoneHistory: Array<{ timeZone: string; effectiveAt: Date }>;
  laborRateHistory: Array<{
    workerType: WorkerType;
    rateUsd: number;
    effectiveAt: Date;
  }>;
}

export interface AttendancePunchInput {
  projectId: string;
  companyId: string;
  actorId: string;
  action: "clock_in" | "clock_out";
  shiftId: string;
  submissionId: string;
  capturedAt: Date;
  syncedOffline?: boolean;
  gps: {
    lat: number;
    lng: number;
    accuracyMeters: number;
    deviceCapturedAt: Date;
  };
  note?: string;
  clockComparison?: {
    serverTime: Date;
    clientRequestAt: Date;
    clientResponseAt: Date;
  };
}

export interface AttendanceDailyRecordFromShift {
  workDate: string;
  approvedHours: 0;
  shiftLaborAttribution?: ShiftLaborAttribution;
  checkIn?: Date;
  checkOut?: Date;
  gpsFlags: AttendanceGpsFlag[];
  clockReviewSignals: AttendanceClockReviewSignal[];
}

export interface CompleteAttendanceShiftInput {
  projectId: string;
  workerId: string;
  shiftId: string;
  expectedUpdatedAt: Date;
  updatedAt: Date;
  existingShift: AttendanceShiftSnapshot;
  checkOut: RawAttendancePunch;
  status: "closed" | "needs_review";
  dailyPortions: AttendanceDailyPortion[];
  dailyRecords: AttendanceDailyRecordFromShift[];
}

export interface AttendancePunchDataAccess {
  getProject(projectId: string): Promise<AttendancePunchProject | null>;
  getWorkerProfile(
    clerkUserId: string,
    companyId: string,
  ): Promise<{ id: string; workerType?: WorkerType } | null>;
  findShift(
    projectId: string,
    workerId: string,
    shiftId: string,
  ): Promise<AttendanceShiftSnapshot | null>;
  findShiftBySubmissionId(
    projectId: string,
    workerId: string,
    submissionId: string,
  ): Promise<AttendanceShiftSnapshot | null>;
  findOpenShift(
    projectId: string,
    workerId: string,
  ): Promise<AttendanceShiftSnapshot | null>;
  createShift(
    shift: AttendanceShiftSnapshot,
  ): Promise<AttendanceShiftSnapshot>;
  completeShift(
    input: CompleteAttendanceShiftInput,
  ): Promise<AttendanceShiftSnapshot | null>;
}

export type AttendancePunchResult =
  | {
      success: true;
      duplicate: boolean;
      shift: AttendanceShiftSnapshot;
    }
  | {
      success: false;
      code: "invalid" | "forbidden" | "not_found" | "conflict";
      reason: string;
    };

function failure(
  code: Exclude<AttendancePunchResult, { success: true }>["code"],
  reason: string,
): AttendancePunchResult {
  return { success: false, code, reason };
}

function validDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function inputFingerprint(input: AttendancePunchInput): string {
  const content = {
    action: input.action,
    shiftId: input.shiftId,
    capturedAt: input.capturedAt.toISOString(),
    syncedOffline: input.syncedOffline ?? false,
    gps: {
      lat: input.gps.lat,
      lng: input.gps.lng,
      accuracyMeters: input.gps.accuracyMeters,
      deviceCapturedAt: input.gps.deviceCapturedAt.toISOString(),
    },
    note: input.note?.trim() ?? "",
    clockComparison: input.clockComparison
      ? {
          serverTime: input.clockComparison.serverTime.toISOString(),
          clientRequestAt: input.clockComparison.clientRequestAt.toISOString(),
          clientResponseAt: input.clockComparison.clientResponseAt.toISOString(),
        }
      : null,
  };
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}

function effectiveTimeZone(
  project: AttendancePunchProject,
  capturedAt: Date,
): { timeZone: string; effectiveAt: Date } | null {
  const entry = project.timeZoneHistory.reduce<
    { timeZone: string; effectiveAt: Date } | undefined
  >((selected, candidate) => {
    if (
      !validDate(candidate.effectiveAt) ||
      candidate.effectiveAt.getTime() > capturedAt.getTime()
    ) {
      return selected;
    }
    if (
      !selected ||
      candidate.effectiveAt.getTime() >= selected.effectiveAt.getTime()
    ) {
      return candidate;
    }
    return selected;
  }, undefined);
  if (!entry) return null;

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: entry.timeZone });
  } catch {
    return null;
  }
  return entry;
}

function effectiveRate(
  project: AttendancePunchProject,
  workerType: WorkerType | undefined,
  capturedAt: Date,
): { rateUsd: number; effectiveAt: Date } | null {
  if (!workerType) return null;
  const entry = project.laborRateHistory.reduce<
    { rateUsd: number; effectiveAt: Date } | undefined
  >((selected, candidate) => {
    if (
      candidate.workerType !== workerType ||
      !validDate(candidate.effectiveAt) ||
      candidate.effectiveAt.getTime() > capturedAt.getTime() ||
      !Number.isFinite(candidate.rateUsd) ||
      candidate.rateUsd <= 0
    ) {
      return selected;
    }
    if (
      !selected ||
      candidate.effectiveAt.getTime() >= selected.effectiveAt.getTime()
    ) {
      return candidate;
    }
    return selected;
  }, undefined);
  return entry ?? null;
}

function clockReviewSignals(
  capturedAt: Date,
  serverReceivedAt: Date,
  comparison: AttendancePunchInput["clockComparison"],
): ClockReviewSignal[] {
  const signals: ClockReviewSignal[] = [];

  if (
    capturedAt.getTime() >
    serverReceivedAt.getTime() + CLOCK_OFFSET_THRESHOLD_MS
  ) {
    signals.push({
      type: "FUTURE_PUNCH",
      detectedAt: serverReceivedAt,
    });
  }

  if (
    !comparison ||
    !validDate(comparison.serverTime) ||
    !validDate(comparison.clientRequestAt) ||
    !validDate(comparison.clientResponseAt) ||
    comparison.clientResponseAt.getTime() <
      comparison.clientRequestAt.getTime() ||
    comparison.clientResponseAt.getTime() < capturedAt.getTime() ||
    serverReceivedAt.getTime() - comparison.clientResponseAt.getTime() >
      CLOCK_OFFSET_THRESHOLD_MS ||
    serverReceivedAt.getTime() < comparison.clientResponseAt.getTime()
  ) {
    return signals;
  }

  const minimum =
    comparison.serverTime.getTime() - comparison.clientResponseAt.getTime();
  const maximum =
    comparison.serverTime.getTime() - comparison.clientRequestAt.getTime();
  const offsetRangeMs = {
    minimum: Math.min(minimum, maximum),
    maximum: Math.max(minimum, maximum),
  };

  if (
    offsetRangeMs.minimum > CLOCK_OFFSET_THRESHOLD_MS ||
    offsetRangeMs.maximum < -CLOCK_OFFSET_THRESHOLD_MS
  ) {
    signals.push({
      type: "CLOCK_OFFSET",
      detectedAt: comparison.clientResponseAt,
      offsetRangeMs,
    });
  }
  return signals;
}

function localWorkDate(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const year = parts.find(({ type }) => type === "year")?.value;
  const month = parts.find(({ type }) => type === "month")?.value;
  const day = parts.find(({ type }) => type === "day")?.value;
  if (!year || !month || !day) {
    throw new RangeError("Unable to determine the local work date.");
  }
  return `${year.padStart(4, "0")}-${month}-${day}`;
}

function makeDailyRecords(
  shift: AttendanceShiftSnapshot,
  checkOut: RawAttendancePunch,
  portions: AttendanceDailyPortion[],
  timeZone: string,
): AttendanceDailyRecordFromShift[] {
  const rateSnapshot =
    shift.workerType &&
    shift.rateUsd !== undefined &&
    shift.rateEffectiveAt
      ? {
          shiftId: shift.shiftId,
          approvedHoursMs: 0,
          workerType: shift.workerType,
          rateUsd: shift.rateUsd,
          rateEffectiveAt: shift.rateEffectiveAt,
          shiftStartedAt: shift.checkIn.capturedAt,
        }
      : undefined;

  const rawPunches = [
    { action: "clock_in" as const, punch: shift.checkIn },
    { action: "clock_out" as const, punch: checkOut },
  ];
  const checkInDate = localWorkDate(shift.checkIn.capturedAt, timeZone);
  const checkOutDate = localWorkDate(checkOut.capturedAt, timeZone);
  const clockSignals = rawPunches.flatMap(({ action, punch }) =>
    punch.clockReviewSignals.map((signal) => ({
      ...signal,
      shiftId: shift.shiftId,
      action,
    })),
  );

  return portions.map(({ workDate }) => ({
    workDate,
    approvedHours: 0,
    ...(rateSnapshot && { shiftLaborAttribution: rateSnapshot }),
    ...(checkInDate === workDate && {
      checkIn: shift.checkIn.capturedAt,
    }),
    ...(checkOutDate === workDate && { checkOut: checkOut.capturedAt }),
    gpsFlags: rawPunches
      .filter(
        ({ punch }) =>
          localWorkDate(punch.capturedAt, timeZone) === workDate,
      )
      .map(({ action, punch }) => ({
        shiftId: shift.shiftId,
        action,
        lowAccuracy: punch.gps.flags.includes("LOW_GPS_ACCURACY"),
        outsidePerimeter: punch.gps.flags.includes("OUTSIDE_PERIMETER"),
        lat: punch.gps.lat,
        lng: punch.gps.lng,
        accuracyMeters: punch.gps.accuracyMeters,
        deviceCapturedAt: punch.gps.deviceCapturedAt,
      })),
    clockReviewSignals: clockSignals,
  }));
}

export async function submitAttendancePunch(
  input: AttendancePunchInput,
  runner: AtomicTransactionRunner,
  dataAccess: AttendancePunchDataAccess,
  options: { now?: () => Date } = {},
): Promise<AttendancePunchResult> {
  if (
    !input.projectId.trim() ||
    !input.companyId.trim() ||
    !input.actorId.trim() ||
    !input.shiftId.trim() ||
    !input.submissionId.trim() ||
    !validDate(input.capturedAt) ||
    !validDate(input.gps.deviceCapturedAt)
  ) {
    return failure("invalid", "Attendance punch details are invalid.");
  }

  const now = options.now ?? (() => new Date());
  const fingerprint = inputFingerprint(input);

  return runner(async () => {
    const project = await dataAccess.getProject(input.projectId);
    if (!project || project.companyId !== input.companyId) {
      return failure("forbidden", "Project access is required.");
    }
    const profile = await dataAccess.getWorkerProfile(
      input.actorId,
      input.companyId,
    );
    if (!profile?.id) {
      return failure("forbidden", "Worker identity could not be verified.");
    }

    const replay = await dataAccess.findShiftBySubmissionId(
      input.projectId,
      profile.id,
      input.submissionId,
    );
    if (replay) {
      const replayedPunch =
        replay.checkIn.submissionId === input.submissionId
          ? replay.checkIn
          : replay.checkOut;
      if (
        replayedPunch?.fingerprint === fingerprint &&
        replay.shiftId === input.shiftId
      ) {
        return { success: true, duplicate: true, shift: replay };
      }
      return failure(
        "conflict",
        "This submission identifier was already used for different punch data.",
      );
    }

    const existing = await dataAccess.findShift(
      input.projectId,
      profile.id,
      input.shiftId,
    );
    if (input.action === "clock_in") {
      if (existing) {
        return failure("conflict", "This shift identifier is already in use.");
      }
      if (await dataAccess.findOpenShift(input.projectId, profile.id)) {
        return failure(
          "conflict",
          "An open shift already exists for this worker and project.",
        );
      }

      const serverReceivedAt = now();
      if (!validDate(serverReceivedAt)) {
        return failure("invalid", "Server receipt time is invalid.");
      }
      const gps = validateGpsSubmission({
        lat: input.gps.lat,
        lng: input.gps.lng,
        accuracyMeters: input.gps.accuracyMeters,
        deviceCapturedAt: input.gps.deviceCapturedAt,
        zonePolygon: project.geofence,
        thresholdMeters: project.gpsAccuracyThresholdMeters,
      });
      const timeZone = effectiveTimeZone(project, input.capturedAt);
      const rate = effectiveRate(project, profile.workerType, input.capturedAt);
      const signals = clockReviewSignals(
        input.capturedAt,
        serverReceivedAt,
        input.clockComparison,
      );
      if (!timeZone) {
        signals.push({
          type: "TIME_ZONE_UNRESOLVED",
          detectedAt: serverReceivedAt,
        });
      }
      const shift: AttendanceShiftSnapshot = {
        shiftId: input.shiftId,
        projectId: input.projectId,
        workerId: profile.id,
        status: "open",
        ...(timeZone && {
          timeZone: timeZone.timeZone,
          timeZoneEffectiveAt: timeZone.effectiveAt,
        }),
        ...(profile.workerType && { workerType: profile.workerType }),
        ...(rate && {
          rateUsd: rate.rateUsd,
          rateEffectiveAt: rate.effectiveAt,
        }),
        checkIn: {
          submissionId: input.submissionId,
          fingerprint,
          capturedAt: input.capturedAt,
          serverReceivedAt,
          ...(input.syncedOffline !== undefined && {
            syncedOffline: input.syncedOffline,
          }),
          gps,
          ...(input.note?.trim() && { note: input.note.trim() }),
          clockReviewSignals: signals,
        },
        dailyPortions: [],
        createdAt: serverReceivedAt,
        updatedAt: serverReceivedAt,
      };
      const created = await dataAccess.createShift(shift);
      return { success: true, duplicate: false, shift: created };
    }

    if (!existing) {
      return failure("not_found", "Open attendance shift not found.");
    }
    if (existing.status !== "open" || existing.checkOut) {
      return failure("conflict", "This shift has already been closed.");
    }

    const serverReceivedAt = now();
    if (!validDate(serverReceivedAt)) {
      return failure("invalid", "Server receipt time is invalid.");
    }
    const gps = validateGpsSubmission({
      lat: input.gps.lat,
      lng: input.gps.lng,
      accuracyMeters: input.gps.accuracyMeters,
      deviceCapturedAt: input.gps.deviceCapturedAt,
      zonePolygon: project.geofence,
      thresholdMeters: project.gpsAccuracyThresholdMeters,
    });
    const signals = clockReviewSignals(
      input.capturedAt,
      serverReceivedAt,
      input.clockComparison,
    );
    const checkOut: RawAttendancePunch = {
      submissionId: input.submissionId,
      fingerprint,
      capturedAt: input.capturedAt,
      serverReceivedAt,
      ...(input.syncedOffline !== undefined && {
        syncedOffline: input.syncedOffline,
      }),
      gps,
      ...(input.note?.trim() && { note: input.note.trim() }),
      clockReviewSignals: signals,
    };
    const checkoutBeforeCheckIn =
      input.capturedAt.getTime() < existing.checkIn.capturedAt.getTime();
    if (checkoutBeforeCheckIn) {
      checkOut.clockReviewSignals.push({
        type: "CHECKOUT_BEFORE_CHECKIN",
        detectedAt: serverReceivedAt,
      });
    }

    let status: CompleteAttendanceShiftInput["status"] = "closed";
    let dailyPortions: AttendanceDailyPortion[] = [];
    let dailyRecords: AttendanceDailyRecordFromShift[] = [];
    if (!existing.timeZone || checkoutBeforeCheckIn) {
      status = "needs_review";
    } else {
      dailyPortions = await splitAttendanceDailyHours(
        existing.checkIn.capturedAt,
        input.capturedAt,
        existing.timeZone,
      );
      dailyRecords = makeDailyRecords(
        existing,
        checkOut,
        dailyPortions,
        existing.timeZone,
      );
    }

    const completed = await dataAccess.completeShift({
      projectId: input.projectId,
      workerId: profile.id,
      shiftId: existing.shiftId,
      expectedUpdatedAt: existing.updatedAt,
      updatedAt: serverReceivedAt,
      existingShift: existing,
      checkOut,
      status,
      dailyPortions,
      dailyRecords,
    });
    if (!completed) {
      return failure(
        "conflict",
        "Attendance shift changed while you were saving. Reload and retry.",
      );
    }
    return { success: true, duplicate: false, shift: completed };
  });
}
