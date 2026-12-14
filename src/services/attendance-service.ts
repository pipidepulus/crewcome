import {
  planDailyLaborChange,
  reconcileLaborHours,
  type PackageAllocation,
} from "./labor-reconciliation";
import type {
  AttendanceAuditEntry,
  AttendanceAuditSnapshot,
  AttendanceReviewStatus,
  ShiftLaborAttribution,
} from "../lib/models/attendance-record";

export type ApproverRole = "admin" | "supervisor";

export type DailyAttendanceChange =
  | {
      kind: "approval";
      approvedHours: number;
      allocations?: PackageAllocation[];
      shiftApprovedHours?: Array<{
        shiftId: string;
        approvedHoursMs: number;
      }>;
    }
  | { kind: "allocation"; allocations: PackageAllocation[] }
  | { kind: "rejection" };

export interface DailyAttendanceRecord {
  recordId: string;
  projectId: string;
  workerId: string;
  workDate: string;
  approvedHours: number;
  allocatedPackageHours: PackageAllocation[];
  unallocatedHours: number;
  reviewStatus?: AttendanceReviewStatus;
  approvedBy?: string;
  approvedAt?: Date;
  updatedAt: Date;
  attendanceAuditTrail?: AttendanceAuditEntry[];
  shiftLaborAttributions?: ShiftLaborAttribution[];
  hasLaborCostConsolidation: boolean;
}

export interface DailyAttendanceMutationInput {
  projectId: string;
  companyId: string;
  attendanceRecordId: string;
  actorId: string;
  actorProfileId: string;
  approverRole: ApproverRole;
  expectedUpdatedAt: Date;
  reason: string;
  change: DailyAttendanceChange;
}

export interface SaveAttendanceRecordInput {
  projectId: string;
  attendanceRecordId: string;
  expectedUpdatedAt: Date;
  approvedHours: number;
  approvedBy?: string;
  approvedAt?: Date;
  allocatedPackageHours: PackageAllocation[];
  shiftLaborAttributions?: ShiftLaborAttribution[];
  unallocatedHours: number;
  reviewStatus: AttendanceReviewStatus;
  auditEntry: AttendanceAuditEntry;
  invalidateLaborCostConsolidation: boolean;
}

export interface AttendanceDataAccess {
  getAttendanceRecord: (
    projectId: string,
    attendanceRecordId: string,
  ) => Promise<DailyAttendanceRecord | null>;
  getProject: (
    projectId: string,
  ) => Promise<{ companyId: string; supervisorId: string } | null>;
  hasProjectWorkPackages: (
    projectId: string,
    workPackageIds: string[],
  ) => Promise<boolean>;
  saveAttendanceRecord: (
    input: SaveAttendanceRecordInput,
  ) => Promise<DailyAttendanceRecord | null>;
}

export interface AtomicTransactionRunner {
  <T>(fn: () => Promise<T>): Promise<T>;
}

export type DailyAttendanceMutationResult =
  | { success: true; record: DailyAttendanceRecord }
  | {
      success: false;
      code: "invalid" | "forbidden" | "not_found" | "conflict";
      reason: string;
    };

function failure(
  code: Exclude<DailyAttendanceMutationResult, { success: true }>["code"],
  reason: string,
): DailyAttendanceMutationResult {
  return { success: false, code, reason };
}

function getReviewStatus(record: DailyAttendanceRecord): AttendanceReviewStatus {
  return record.reviewStatus ?? (record.approvedHours > 0 ? "approved" : "pending");
}

function makeSnapshot(
  reviewStatus: AttendanceReviewStatus,
  approvedHours: number,
  allocations: readonly PackageAllocation[],
  unallocatedHours: number,
  shiftLaborAttributions: readonly ShiftLaborAttribution[],
): AttendanceAuditSnapshot {
  return {
    reviewStatus,
    approvedHours,
    allocatedPackageHours: allocations.map((allocation) => ({ ...allocation })),
    unallocatedHours,
    ...(shiftLaborAttributions.length > 0 && {
      shiftApprovedHours: shiftLaborAttributions.map(
        ({ shiftId, approvedHoursMs }) => ({ shiftId, approvedHoursMs }),
      ),
    }),
  };
}

export async function changeDailyAttendance(
  input: DailyAttendanceMutationInput,
  runner: AtomicTransactionRunner,
  dataAccess: AttendanceDataAccess,
): Promise<DailyAttendanceMutationResult> {
  const reason = input.reason.trim();
  if (!reason) return failure("invalid", "A change reason is required.");
  if (!input.actorId.trim() || !input.actorProfileId.trim()) {
    return failure("forbidden", "The reviewer identity could not be verified.");
  }
  if (
    !(input.expectedUpdatedAt instanceof Date) ||
    Number.isNaN(input.expectedUpdatedAt.getTime())
  ) {
    return failure("invalid", "The expected attendance version is invalid.");
  }

  return runner(async () => {
    const project = await dataAccess.getProject(input.projectId);
    if (!project || project.companyId !== input.companyId) {
      return failure("forbidden", "Project access is required.");
    }
    if (
      input.approverRole === "supervisor" &&
      project.supervisorId !== input.actorProfileId
    ) {
      return failure(
        "forbidden",
        "Supervisor is not assigned to this project.",
      );
    }

    const existing = await dataAccess.getAttendanceRecord(
      input.projectId,
      input.attendanceRecordId,
    );
    if (!existing) return failure("not_found", "Attendance record not found.");
    if (existing.workerId === input.actorProfileId) {
      return failure(
        "forbidden",
        "A supervisor or admin cannot approve their own attendance hours.",
      );
    }
    if (existing.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) {
      return failure(
        "conflict",
        "Attendance record changed since it was opened. Reload and try again.",
      );
    }

    const currentStatus = getReviewStatus(existing);
    const previous = makeSnapshot(
      currentStatus,
      existing.approvedHours,
      existing.allocatedPackageHours,
      existing.unallocatedHours,
      existing.shiftLaborAttributions ?? [],
    );
    const at = new Date();
    let updatedStatus = currentStatus;
    let approvedHours = existing.approvedHours;
    let allocations = existing.allocatedPackageHours.map((allocation) => ({
      ...allocation,
    }));
    let shiftLaborAttributions = (
      existing.shiftLaborAttributions ?? []
    ).map((attribution) => ({ ...attribution }));
    let unallocatedHours = existing.unallocatedHours;
    let action: AttendanceAuditEntry["action"];

    if (input.change.kind === "rejection") {
      if (
        currentStatus !== "pending" ||
        existing.approvedHours !== 0 ||
        existing.allocatedPackageHours.some(({ durationMs }) => durationMs > 0) ||
        existing.unallocatedHours !== 0
      ) {
        return failure(
          "conflict",
          "Only an unreconciled pending attendance record can be rejected.",
        );
      }
      action = "rejected";
      updatedStatus = "rejected";
    } else {
      let plan;
      try {
        const previousBalance = {
          approvedMs: existing.approvedHours,
          allocations: existing.allocatedPackageHours,
          unallocatedMs: existing.unallocatedHours,
        };
        if (input.change.kind === "approval") {
          if (currentStatus === "rejected") {
            return failure(
              "conflict",
              "Rejected attendance cannot be approved or adjusted.",
            );
          }
          const allocatedHours = existing.allocatedPackageHours.reduce(
            (total, allocation) => total + allocation.durationMs,
            0,
          );
          if (
            input.change.approvedHours < allocatedHours &&
            input.change.allocations === undefined
          ) {
            return failure(
              "invalid",
              "Correct allocations in the same operation before reducing approved hours.",
            );
          }
          plan = planDailyLaborChange({
            workDate: existing.workDate,
            previous: previousBalance,
            change: {
              kind: "approval",
              approvedMs: input.change.approvedHours,
              ...(input.change.allocations !== undefined && {
                correctedAllocations: input.change.allocations,
              }),
            },
            actorId: input.actorId,
            reason,
            at,
          });
          action = currentStatus === "approved" ? "adjusted" : "approved";
          updatedStatus = "approved";
        } else {
          if (currentStatus !== "approved") {
            return failure(
              "conflict",
              "Attendance must be approved before hours can be allocated.",
            );
          }
          plan = planDailyLaborChange({
            workDate: existing.workDate,
            previous: previousBalance,
            change: {
              kind: "allocation",
              allocations: input.change.allocations,
            },
            actorId: input.actorId,
            reason,
            at,
          });
          action = "allocated";
        }
        approvedHours = plan.updated.approvedMs;
        allocations = plan.updated.allocations.map((allocation) => ({
          ...allocation,
        }));
        if (input.change.kind === "approval") {
          const currentAttributions = existing.shiftLaborAttributions ?? [];
          if (currentAttributions.length > 0) {
            const requested = input.change.shiftApprovedHours;
            if (currentAttributions.length > 1 && requested === undefined) {
              return failure(
                "invalid",
                "Provide approved hours for every shift in this daily record.",
              );
            }
            if (requested === undefined) {
              shiftLaborAttributions = currentAttributions.map(
                (attribution) => ({
                  ...attribution,
                  approvedHoursMs: approvedHours,
                }),
              );
            } else {
              const requestedIds = new Set(
                requested.map(({ shiftId }) => shiftId),
              );
              if (
                requestedIds.size !== requested.length ||
                requested.length !== currentAttributions.length ||
                currentAttributions.some(
                  ({ shiftId }) => !requestedIds.has(shiftId),
                ) ||
                requested.some(
                  ({ approvedHoursMs }) =>
                    !Number.isSafeInteger(approvedHoursMs) ||
                    approvedHoursMs < 0,
                ) ||
                requested.reduce(
                  (total, { approvedHoursMs }) => total + approvedHoursMs,
                  0,
                ) !== approvedHours
              ) {
                return failure(
                  "invalid",
                  "Approved shift hours must be non-negative integer milliseconds that sum to daily approved hours.",
                );
              }
              const approvedByShift = new Map(
                requested.map(({ shiftId, approvedHoursMs }) => [
                  shiftId,
                  approvedHoursMs,
                ]),
              );
              shiftLaborAttributions = currentAttributions.map(
                (attribution) => ({
                  ...attribution,
                  approvedHoursMs:
                    approvedByShift.get(attribution.shiftId) ?? 0,
                }),
              );
            }
          } else if (input.change.shiftApprovedHours?.length) {
            return failure(
              "invalid",
              "Shift approvals do not match this attendance record.",
            );
          }
        }
        unallocatedHours = plan.updated.unallocatedMs;
      } catch (cause) {
        return failure(
          "invalid",
          cause instanceof Error
            ? cause.message
            : "Labor reconciliation failed.",
        );
      }
    }

    const workPackageIds = [
      ...new Set(allocations.map(({ workPackageId }) => workPackageId)),
    ];
    if (
      !(await dataAccess.hasProjectWorkPackages(input.projectId, workPackageIds))
    ) {
      return failure(
        "invalid",
        "Every allocated work package must belong to this project.",
      );
    }

    const updated = makeSnapshot(
      updatedStatus,
      approvedHours,
      allocations,
      unallocatedHours,
      shiftLaborAttributions,
    );
    const auditEntry: AttendanceAuditEntry = {
      action,
      actorId: input.actorId,
      actorProfileId: input.actorProfileId,
      at,
      reason,
      previous,
      updated,
    };
    const saved = await dataAccess.saveAttendanceRecord({
      projectId: input.projectId,
      attendanceRecordId: input.attendanceRecordId,
      expectedUpdatedAt: input.expectedUpdatedAt,
      approvedHours,
      ...(input.change.kind === "approval" && {
        approvedBy: input.actorId,
        approvedAt: at,
      }),
      allocatedPackageHours: allocations,
      ...(input.change.kind === "approval" &&
        existing.shiftLaborAttributions?.length && {
          shiftLaborAttributions,
        }),
      unallocatedHours,
      reviewStatus: updatedStatus,
      auditEntry,
      invalidateLaborCostConsolidation: existing.hasLaborCostConsolidation,
    });

    if (!saved) {
      return failure(
        "conflict",
        "Attendance record changed while you were saving. Reload and try again.",
      );
    }
    return { success: true, record: saved };
  });
}
