import {
  type DailyLaborChangeInput,
  planDailyLaborChange,
} from "./labor-reconciliation";

export type ApproverRole = "admin" | "supervisor" | "worker";

export interface ApproveAttendanceInput {
  projectId: string;
  workerId: string;
  workDate: string;
  approvedBy: string; // clerk user id of the person approving
  approverRole: ApproverRole;
  approvedHours: number; // milliseconds
  allocatedPackageHours: Array<{
    workPackageId: string;
    durationMs: number;
  }>;
}

export interface AttendanceDataAccess {
  getAttendanceRecord: (
    projectId: string,
    workerId: string,
    workDate: string
  ) => Promise<{
    approvedHours: number;
    allocations: Array<{ workPackageId: string; durationMs: number }>;
    unallocatedHours: number;
  } | null>;
  saveAttendanceRecord: (record: {
    projectId: string;
    workerId: string;
    workDate: string;
    approvedHours: number;
    approvedBy: string;
    approvedAt: Date;
    allocatedPackageHours: Array<{
      workPackageId: string;
      durationMs: number;
    }>;
    unallocatedHours: number;
  }) => Promise<void>;
  getProjectSupervisorId: (projectId: string) => Promise<string | null>;
}

export interface AtomicTransactionRunner {
  <T>(fn: () => Promise<T>): Promise<T>;
}

export interface ApproveAttendanceResult {
  success: boolean;
  reason?: string;
  approvedHours?: number;
  unallocatedHours?: number;
}

/**
 * Approves worker attendance hours and allocates them to work packages
 * atomically inside a transaction.
 *
 * Authorization rules enforced here (in addition to route-level Clerk role
 * checks):
 *   - A supervisor cannot approve or allocate their own hours.
 *   - A supervisor can only approve workers on projects they supervise.
 *   - An admin can approve any worker on any project.
 *
 * The `runner` and `dataAccess` are injected so the service can be tested
 * without a live MongoDB connection. When `MONGODB_URI` is configured, pass
 * real Mongoose-backed implementations.
 */
export async function approveAndAllocateAttendance(
  input: ApproveAttendanceInput,
  runner: AtomicTransactionRunner,
  dataAccess: AttendanceDataAccess
): Promise<ApproveAttendanceResult> {
  const {
    projectId,
    workerId,
    workDate,
    approvedBy,
    approverRole,
    approvedHours,
    allocatedPackageHours,
  } = input;

  // Authorization: a worker cannot approve their own hours.
  if (approvedBy === workerId) {
    return {
      success: false,
      reason: "A supervisor or admin cannot approve their own attendance hours",
    };
  }

  // Authorization: a supervisor can only approve workers on their own project.
  if (approverRole === "supervisor") {
    const projectSupervisorId = await dataAccess.getProjectSupervisorId(
      projectId
    );
    if (!projectSupervisorId || projectSupervisorId !== approvedBy) {
      return {
        success: false,
        reason:
          "Supervisor is not assigned to this project and cannot approve attendance here",
      };
    }
  }

  // Admin can approve on any project; no additional project check needed here.

  // Load existing record to compute the labor reconciliation delta.
  const existing = await dataAccess.getAttendanceRecord(
    projectId,
    workerId,
    workDate
  );

  let result: ReturnType<typeof planDailyLaborChange>;

  if (!existing) {
    // New record: validate allocations directly against approved hours.
    const allocatedMs = allocatedPackageHours.reduce(
      (sum, a) => sum + a.durationMs,
      0
    );
    if (allocatedMs > approvedHours) {
      return {
        success: false,
        reason: "Allocated hours cannot exceed approved hours",
      };
    }
    result = {
      updated: {
        approvedMs: approvedHours,
        allocations: allocatedPackageHours,
        unallocatedMs: approvedHours - allocatedMs,
      },
      audit: {
        kind: "approval",
        actorId: approvedBy,
        reason: "Approved attendance hours",
        workDate,
        at: new Date(),
        previous: { approvedMs: 0, allocations: [], unallocatedMs: 0 },
        updated: {
          approvedMs: approvedHours,
          allocations: allocatedPackageHours,
          unallocatedMs: approvedHours - allocatedMs,
        },
      },
    };
  } else {
    const previous = {
      approvedMs: existing.approvedHours,
      allocations: existing.allocations,
      unallocatedMs: existing.unallocatedHours,
    };

    const changeInput: DailyLaborChangeInput = {
      workDate,
      previous,
      change: {
        kind: "approval",
        approvedMs: approvedHours,
        correctedAllocations: allocatedPackageHours,
      },
      actorId: approvedBy,
      reason: "Approved attendance hours",
      at: new Date(),
    };

    try {
      result = planDailyLaborChange(changeInput);
    } catch (cause) {
      return {
        success: false,
        reason:
          cause instanceof Error
            ? `Labor reconciliation failed: ${cause.message}`
            : "Labor reconciliation failed",
      };
    }
  }

  // Execute inside an atomic transaction. The runner is responsible for
  // opening/committing/rolling back the MongoDB session. In tests the runner
  // simply executes the function directly.
  try {
    await runner(async () => {
      await dataAccess.saveAttendanceRecord({
        projectId,
        workerId,
        workDate,
        approvedHours: result.updated.approvedMs,
        approvedBy,
        approvedAt: new Date(),
        allocatedPackageHours: result.updated.allocations,
        unallocatedHours: result.updated.unallocatedMs,
      });
    });
  } catch (cause) {
    return {
      success: false,
      reason:
        cause instanceof Error
          ? `Atomic transaction failed: ${cause.message}`
          : "Atomic transaction failed",
    };
  }

  return {
    success: true,
    approvedHours: result.updated.approvedMs,
    unallocatedHours: result.updated.unallocatedMs,
  };
}
