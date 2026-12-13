import type { WorkerType } from "../lib/worker-types";
import type { ProjectStatus } from "../lib/models/project";

const millisecondsPerHour = 60 * 60 * 1000;

export interface PlannedLaborPackage {
  primaryWorkerType?: WorkerType;
  targetLaborHours: number;
}

export interface ShiftLaborAttribution {
  shiftId: string;
  approvedHoursMs: number;
  workerType: WorkerType;
  rateUsd: number;
  rateEffectiveAt: Date;
  shiftStartedAt: Date;
}

export interface DailyLaborActual {
  approvedHoursMs: number;
  shiftLaborAttributions?: ShiftLaborAttribution[];
}

export type LaborCostResult =
  | { status: "available"; totalCostUsd: number }
  | {
      status: "unavailable";
      reason:
        | "missing_plan"
        | "missing_worker_type"
        | "missing_rate"
        | "missing_shift_attribution"
        | "incomplete_shift_attribution";
      uncostedApprovedHoursMs?: number;
    };

export interface ProjectCostDateRange {
  startDate: string;
  endDate: string;
}

export interface ProjectCostDateRanges {
  current: ProjectCostDateRange;
  previous: ProjectCostDateRange;
}

export type ProjectCostTrend =
  | { status: "available"; deltaUsd: number; changePercent: number | null }
  | { status: "unavailable" };

export interface ProjectReportResponse {
  project: {
    id: string;
    name: string;
    code: string;
    status: ProjectStatus;
    timeZone: string;
  };
  dateRanges: ProjectCostDateRanges;
  costs: {
    planned: LaborCostResult;
    actual: LaborCostResult;
    currentPeriod: LaborCostResult;
    previousPeriod: LaborCostResult;
    trend: ProjectCostTrend;
  };
  laborHours: {
    approved: number;
    currentPeriod: number;
    previousPeriod: number;
    trend: { status: "available"; deltaHours: number };
  };
}

export interface ProjectCostReportInput {
  project: ProjectReportResponse["project"] & {
    laborRatesUsd: Partial<Record<WorkerType, number>>;
  };
  workPackages: readonly PlannedLaborPackage[];
  attendanceRecords: readonly {
    workDate: string;
    approvedHours: number;
    shiftLaborAttributions?: ShiftLaborAttribution[];
  }[];
  now?: Date;
}

export function buildProjectCostReport({
  project,
  workPackages,
  attendanceRecords,
  now = new Date(),
}: ProjectCostReportInput): ProjectReportResponse {
  const dateRanges = getProjectCostDateRanges(project.timeZone, now);
  const currentPeriodRecords = recordsInDateRange(
    attendanceRecords,
    dateRanges.current,
  );
  const previousPeriodRecords = recordsInDateRange(
    attendanceRecords,
    dateRanges.previous,
  );
  const currentPeriod = calculateActualLaborCostUsd(
    currentPeriodRecords.map(toDailyActual),
  );
  const previousPeriod = calculateActualLaborCostUsd(
    previousPeriodRecords.map(toDailyActual),
  );
  const currentHours = sumApprovedLaborHours(currentPeriodRecords);
  const previousHours = sumApprovedLaborHours(previousPeriodRecords);

  return {
    project: {
      id: project.id,
      name: project.name,
      code: project.code,
      status: project.status,
      timeZone: project.timeZone,
    },
    dateRanges,
    costs: {
      planned: calculatePlannedLaborCostUsd(
        workPackages,
        project.laborRatesUsd,
      ),
      actual: calculateActualLaborCostUsd(
        attendanceRecords.map(toDailyActual),
      ),
      currentPeriod,
      previousPeriod,
      trend: calculateCostTrend(currentPeriod, previousPeriod),
    },
    laborHours: {
      approved: sumApprovedLaborHours(attendanceRecords),
      currentPeriod: currentHours,
      previousPeriod: previousHours,
      trend: {
        status: "available",
        deltaHours: roundToTwoDecimals(currentHours - previousHours),
      },
    },
  };
}

export function calculatePlannedLaborCostUsd(
  packages: readonly PlannedLaborPackage[],
  rates: Partial<Record<WorkerType, number>>,
): LaborCostResult {
  if (packages.length === 0) {
    return { status: "unavailable", reason: "missing_plan" };
  }

  let totalCents = 0;

  for (const workPackage of packages) {
    assertFiniteNonNegative(
      workPackage.targetLaborHours,
      "Target labor hours",
    );

    if (!workPackage.primaryWorkerType) {
      return { status: "unavailable", reason: "missing_worker_type" };
    }

    const rateUsd = rates[workPackage.primaryWorkerType];
    if (rateUsd === undefined) {
      return { status: "unavailable", reason: "missing_rate" };
    }

    assertPositiveFinite(rateUsd, "Labor rate");
    totalCents += Math.round(workPackage.targetLaborHours * rateUsd * 100);
  }

  return { status: "available", totalCostUsd: totalCents / 100 };
}

export function getProjectCostDateRanges(
  timeZone: string,
  now: Date = new Date(),
): ProjectCostDateRanges {
  const endDate = formatProjectDate(now, timeZone);
  const currentStartDate = addCalendarDays(endDate, -6);
  const previousEndDate = addCalendarDays(endDate, -7);
  const previousStartDate = addCalendarDays(endDate, -13);

  return {
    current: { startDate: currentStartDate, endDate },
    previous: {
      startDate: previousStartDate,
      endDate: previousEndDate,
    },
  };
}

export function calculateActualLaborCostUsd(
  records: readonly DailyLaborActual[],
): LaborCostResult {
  let totalCents = 0;
  let uncostedApprovedHoursMs = 0;
  let missingShiftAttribution = false;
  let incompleteShiftAttribution = false;

  for (const record of records) {
    assertFiniteNonNegative(record.approvedHoursMs, "Approved hours");

    if (record.approvedHoursMs === 0) {
      if (record.shiftLaborAttributions?.some(({ approvedHoursMs }) => approvedHoursMs > 0)) {
        incompleteShiftAttribution = true;
      }
      continue;
    }

    const attributions = record.shiftLaborAttributions;
    if (!attributions || attributions.length === 0) {
      missingShiftAttribution = true;
      uncostedApprovedHoursMs += record.approvedHoursMs;
      continue;
    }

    const uniqueShiftIds = new Set<string>();
    let attributedHoursMs = 0;

    for (const attribution of attributions) {
      if (!attribution.shiftId || uniqueShiftIds.has(attribution.shiftId)) {
        incompleteShiftAttribution = true;
        continue;
      }

      uniqueShiftIds.add(attribution.shiftId);
      assertFiniteNonNegative(
        attribution.approvedHoursMs,
        "Shift approved hours",
      );
      assertPositiveFinite(attribution.rateUsd, "Shift labor rate");

      if (
        !Number.isFinite(attribution.rateEffectiveAt.getTime()) ||
        !Number.isFinite(attribution.shiftStartedAt.getTime()) ||
        attribution.rateEffectiveAt > attribution.shiftStartedAt
      ) {
        throw new RangeError("Shift labor rate must be effective by shift start.");
      }

      attributedHoursMs += attribution.approvedHoursMs;
    }

    if (attributedHoursMs !== record.approvedHoursMs) {
      incompleteShiftAttribution = true;
      uncostedApprovedHoursMs += Math.max(
        0,
        record.approvedHoursMs - attributedHoursMs,
      );
      continue;
    }

    for (const attribution of attributions) {
      const shiftCostCents = Math.round(
        (attribution.approvedHoursMs / millisecondsPerHour) *
          attribution.rateUsd *
          100,
      );
      totalCents += shiftCostCents;
    }
  }

  if (missingShiftAttribution) {
    return {
      status: "unavailable",
      reason: "missing_shift_attribution",
      uncostedApprovedHoursMs,
    };
  }

  if (incompleteShiftAttribution) {
    return {
      status: "unavailable",
      reason: "incomplete_shift_attribution",
      uncostedApprovedHoursMs,
    };
  }

  return { status: "available", totalCostUsd: totalCents / 100 };
}

function assertFiniteNonNegative(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a finite non-negative number.`);
  }
}

function recordsInDateRange<
  T extends { workDate: string; approvedHours: number },
>(records: readonly T[], range: ProjectCostDateRange): T[] {
  return records.filter(
    ({ workDate }) => workDate >= range.startDate && workDate <= range.endDate,
  );
}

function toDailyActual(record: {
  approvedHours: number;
  shiftLaborAttributions?: ShiftLaborAttribution[];
}): DailyLaborActual {
  return {
    approvedHoursMs: record.approvedHours,
    shiftLaborAttributions: record.shiftLaborAttributions,
  };
}

function sumApprovedLaborHours(
  records: readonly { approvedHours: number }[],
): number {
  const totalMilliseconds = records.reduce(
    (total, record) => total + record.approvedHours,
    0,
  );
  return roundToTwoDecimals(totalMilliseconds / millisecondsPerHour);
}

function calculateCostTrend(
  current: LaborCostResult,
  previous: LaborCostResult,
): ProjectCostTrend {
  if (current.status !== "available" || previous.status !== "available") {
    return { status: "unavailable" };
  }

  const deltaUsd = roundToTwoDecimals(
    current.totalCostUsd - previous.totalCostUsd,
  );
  const changePercent =
    previous.totalCostUsd === 0
      ? null
      : roundToTwoDecimals((deltaUsd / previous.totalCostUsd) * 100);

  return { status: "available", deltaUsd, changePercent };
}

function roundToTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

function assertPositiveFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a finite positive number.`);
  }
}

function formatProjectDate(date: Date, timeZone: string): string {
  const parts = new Map(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value]),
  );
  const year = parts.get("year");
  const month = parts.get("month");
  const day = parts.get("day");

  if (!year || !month || !day) {
    throw new Error("Unable to resolve the current date in the project time zone.");
  }

  return `${year}-${month}-${day}`;
}

function addCalendarDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return [
    value.getUTCFullYear().toString().padStart(4, "0"),
    (value.getUTCMonth() + 1).toString().padStart(2, "0"),
    value.getUTCDate().toString().padStart(2, "0"),
  ].join("-");
}
