export type GpsDisplayStatus = "clear" | "review" | "alert";

export function hoursToMilliseconds(value: string): number | null {
  if (!value.trim()) return null;
  const milliseconds = Number(value) * 3_600_000;
  if (!Number.isFinite(milliseconds)) return null;
  const roundedMilliseconds = Math.round(milliseconds);
  return Number.isSafeInteger(roundedMilliseconds) && roundedMilliseconds >= 0
    ? roundedMilliseconds
    : null;
}

export function getSuggestedAttendanceHoursMs({
  reviewStatus,
  approvedHoursMs,
  recordedHoursMs,
}: {
  reviewStatus: "pending" | "approved" | "rejected";
  approvedHoursMs: number;
  recordedHoursMs: number | null;
}): number {
  if (
    reviewStatus === "pending" &&
    approvedHoursMs === 0 &&
    recordedHoursMs !== null
  ) {
    return recordedHoursMs;
  }
  return approvedHoursMs;
}

export function parseProductionQuantityInput(value: string): number | null {
  if (!value.trim()) return null;
  const quantity = Number(value);
  return Number.isFinite(quantity) && quantity >= 0 ? quantity : null;
}

export function recordsForSelectedDate<T extends { workDate: string }>(
  records: readonly T[],
  workDate: string,
): T[] {
  if (!workDate) return [];
  return records.filter((record) => record.workDate === workDate);
}

export function recordsForQuery<T extends { workDate: string }>(
  records: readonly T[],
  loadedQueryKey: string | null,
  selectedQueryKey: string,
  workDate: string,
): T[] {
  if (!loadedQueryKey || loadedQueryKey !== selectedQueryKey) return [];
  return recordsForSelectedDate(records, workDate);
}

export function parsePackageAllocationInputs(
  hoursByPackage: Readonly<Record<string, string>>,
  workPackageIds: readonly string[],
  approvedHoursMs: number,
): { workPackageId: string; durationMs: number }[] | null {
  if (!Number.isSafeInteger(approvedHoursMs) || approvedHoursMs < 0) {
    return null;
  }

  const allocations: { workPackageId: string; durationMs: number }[] = [];
  let totalMs = 0;

  for (const workPackageId of workPackageIds) {
    const value = hoursByPackage[workPackageId] ?? "";
    if (!value.trim()) continue;

    const durationMs = hoursToMilliseconds(value);
    if (durationMs === null) return null;
    if (durationMs === 0) continue;

    totalMs += durationMs;
    if (!Number.isSafeInteger(totalMs) || totalMs > approvedHoursMs) {
      return null;
    }

    allocations.push({ workPackageId, durationMs });
  }

  return allocations;
}

export function prepareAttendanceApprovalChange({
  approvedHours,
  reason,
  currentAllocations,
  allocationHours,
  workPackageIds,
}: {
  approvedHours: string;
  reason: string;
  currentAllocations: readonly {
    workPackageId: string;
    durationMs: number;
  }[];
  allocationHours: Readonly<Record<string, string>>;
  workPackageIds: readonly string[];
}):
  | {
      ok: true;
      approvedHoursMs: number;
      reason: string;
      allocations?: { workPackageId: string; durationMs: number }[];
    }
  | {
      ok: false;
      error:
        | "invalid-hours"
        | "reason-required"
        | "missing-package"
        | "invalid-allocations";
    } {
  const approvedHoursMs = hoursToMilliseconds(approvedHours);
  if (approvedHoursMs === null) return { ok: false, error: "invalid-hours" };

  const normalizedReason = reason.trim();
  if (!normalizedReason) return { ok: false, error: "reason-required" };

  const allocatedHoursMs = currentAllocations.reduce(
    (total, allocation) => total + allocation.durationMs,
    0,
  );
  if (approvedHoursMs >= allocatedHoursMs) {
    return {
      ok: true,
      approvedHoursMs,
      reason: normalizedReason,
    };
  }

  if (
    currentAllocations.some(
      ({ workPackageId }) => !workPackageIds.includes(workPackageId),
    )
  ) {
    return { ok: false, error: "missing-package" };
  }

  const allocations = parsePackageAllocationInputs(
    allocationHours,
    workPackageIds,
    approvedHoursMs,
  );
  if (allocations === null) {
    return { ok: false, error: "invalid-allocations" };
  }

  return {
    ok: true,
    approvedHoursMs,
    allocations,
    reason: normalizedReason,
  };
}

export function getGpsDisplayStatus({
  lowAccuracy,
  outsidePerimeter,
}: {
  lowAccuracy: boolean;
  outsidePerimeter: boolean;
}): GpsDisplayStatus {
  if (lowAccuracy) return "review";
  if (outsidePerimeter) return "alert";
  return "clear";
}

export function summarizeDailyHours(
  records: readonly {
    approvedHours: number;
    allocatedPackageHours: readonly { durationMs: number }[];
    unallocatedHours: number;
  }[],
) {
  const totals = records.reduce(
    (sum, record) => ({
      approvedMs: sum.approvedMs + record.approvedHours,
      allocatedMs:
        sum.allocatedMs +
        record.allocatedPackageHours.reduce(
          (allocated, allocation) => allocated + allocation.durationMs,
          0,
        ),
      unallocatedMs: sum.unallocatedMs + record.unallocatedHours,
    }),
    { approvedMs: 0, allocatedMs: 0, unallocatedMs: 0 },
  );

  return {
    ...totals,
    reconciled: totals.approvedMs === totals.allocatedMs + totals.unallocatedMs,
  };
}
