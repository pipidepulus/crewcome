export interface PackageAllocation {
  workPackageId: string;
  durationMs: number;
}

export interface ReconciledLaborHours {
  allocatedMs: number;
  unallocatedMs: number;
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
