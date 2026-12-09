export interface PackageAllocation {
  workPackageId: string;
  durationMs: number;
}

export interface ReconciledLaborHours {
  allocatedMs: number;
  unallocatedMs: number;
}

export interface DailyLaborBalance {
  approvedMs: number;
  allocations: readonly PackageAllocation[];
  unallocatedMs: number;
}

export type DailyLaborChange =
  | { kind: "approval"; approvedMs: number; correctedAllocations?: readonly PackageAllocation[] }
  | { kind: "allocation"; allocations: readonly PackageAllocation[] };

export interface DailyLaborChangeInput {
  workDate: string;
  previous: DailyLaborBalance;
  change: DailyLaborChange;
  actorId: string;
  reason: string;
  at: Date;
}

function assertDuration(durationMs: number): void {
  if (!Number.isSafeInteger(durationMs) || durationMs < 0) {
    throw new RangeError("Duration must be a non-negative safe integer in milliseconds");
  }
}

export function reconcileLaborHours(
  approvedMs: number,
  allocations: readonly PackageAllocation[],
): ReconciledLaborHours {
  assertDuration(approvedMs);

  const packageIds = new Set<string>();
  let allocatedMs = 0;
  for (const allocation of allocations) {
    if (!allocation.workPackageId.trim()) {
      throw new Error("Work package ID must not be empty");
    }
    if (packageIds.has(allocation.workPackageId)) {
      throw new Error("Cannot allocate a duplicate work package");
    }
    packageIds.add(allocation.workPackageId);
    assertDuration(allocation.durationMs);
    allocatedMs += allocation.durationMs;
    assertDuration(allocatedMs);
  }

  if (allocatedMs > approvedMs) {
    throw new RangeError("Allocations cannot exceed approved time");
  }

  return { allocatedMs, unallocatedMs: approvedMs - allocatedMs };
}

export function planDailyLaborChange(input: DailyLaborChangeInput) {
  const date = new Date(`${input.workDate}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.workDate) ||
      Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== input.workDate) {
    throw new Error("Work date must be a valid calendar date");
  }
  if (!input.actorId.trim()) throw new Error("Actor ID is required");
  if (!input.reason.trim()) throw new Error("Change reason is required");
  if (!(input.at instanceof Date) || Number.isNaN(input.at.getTime())) {
    throw new Error("Change time must be valid");
  }
  const prior = reconcileLaborHours(input.previous.approvedMs, input.previous.allocations);
  if (prior.unallocatedMs !== input.previous.unallocatedMs) {
    throw new Error("Previous labor balance is inconsistent");
  }
  const previous = {
    approvedMs: input.previous.approvedMs,
    allocations: input.previous.allocations.map((allocation) => ({ ...allocation })),
    unallocatedMs: prior.unallocatedMs,
  };
  const approvedMs = input.change.kind === "approval"
    ? input.change.approvedMs
    : previous.approvedMs;
  if (input.change.kind === "approval" &&
      input.change.correctedAllocations !== undefined &&
      approvedMs >= previous.approvedMs) {
    throw new Error("Allocation corrections require a decrease in approved time");
  }
  const allocations = (input.change.kind === "approval"
    ? input.change.correctedAllocations ?? previous.allocations
    : input.change.allocations).map((allocation) => ({ ...allocation }));
  const { unallocatedMs } = reconcileLaborHours(approvedMs, allocations);
  const updated = { approvedMs, allocations, unallocatedMs };
  return {
    updated,
    audit: {
      kind: input.change.kind,
      actorId: input.actorId,
      reason: input.reason,
      workDate: input.workDate,
      at: new Date(input.at.getTime()),
      previous,
      updated,
    },
  };
}
