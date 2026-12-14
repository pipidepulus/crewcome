import mongoose, { Types } from "mongoose";
import connectMongo from "../../../../../../../lib/connect-mongodb";
import { AttendanceRecord } from "../../../../../../../lib/models/attendance-record";
import type { AttendanceRecordDocument } from "../../../../../../../lib/models/attendance-record";
import { Project } from "../../../../../../../lib/models/project";
import { WorkPackage } from "../../../../../../../lib/models/work-package";
import { projectAccessRepository } from "../../../../../../../lib/project-access-repository";
import { requireProjectAccess } from "../../../../../../../lib/project-auth";
import { nextAttendanceUpdatedAt } from "../../../../../../../lib/attendance-version";
import { attendanceApiError } from "../../../../../../../lib/attendance-api";
import { requireProjectProfileId } from "../../../../../../../lib/production-report-api";
import { attendanceChangeSchema } from "../../../../../../../lib/attendance-validation";
import {
  changeDailyAttendance,
  type AttendanceDataAccess,
  type AtomicTransactionRunner,
  type DailyAttendanceMutationInput,
  type DailyAttendanceRecord,
  type DailyAttendanceMutationResult,
} from "../../../../../../../services/attendance-service";

type AttendanceRecordForMapping = Pick<
  AttendanceRecordDocument,
  | "projectId"
  | "workerId"
  | "workDate"
  | "approvedHours"
  | "allocatedPackageHours"
  | "unallocatedHours"
  | "reviewStatus"
  | "approvedBy"
  | "approvedAt"
  | "updatedAt"
  | "attendanceAuditTrail"
  | "laborCostConsolidation"
  | "shiftLaborAttributions"
> & { _id: Types.ObjectId | string };

function toDailyAttendanceRecord(
  document: AttendanceRecordForMapping,
): DailyAttendanceRecord {
  return {
    recordId: document._id.toString(),
    projectId: document.projectId,
    workerId: document.workerId,
    workDate: document.workDate,
    approvedHours: document.approvedHours,
    allocatedPackageHours: document.allocatedPackageHours ?? [],
    unallocatedHours: document.unallocatedHours,
    reviewStatus: document.reviewStatus,
    approvedBy: document.approvedBy,
    approvedAt: document.approvedAt,
    updatedAt: document.updatedAt,
    attendanceAuditTrail: document.attendanceAuditTrail ?? [],
    shiftLaborAttributions: document.shiftLaborAttributions ?? [],
    hasLaborCostConsolidation: Boolean(document.laborCostConsolidation),
  };
}

function responseForMutation(result: DailyAttendanceMutationResult): Response {
  if (result.success) return Response.json(result.record);
  const status =
    result.code === "invalid"
      ? 400
      : result.code === "forbidden"
        ? 403
        : result.code === "not_found"
          ? 404
          : 409;
  return Response.json({ error: result.reason }, { status });
}

export async function PATCH(
  request: Request,
  {
    params,
  }: { params: Promise<{ id: string; recordId: string }> },
): Promise<Response> {
  try {
    const { id, recordId } = await params;
    const access = await requireProjectAccess(
      id,
      ["supervisor"],
      projectAccessRepository,
    );
    if (access.role !== "supervisor") {
      return Response.json({ error: "Supervisor access is required." }, { status: 403 });
    }
    const actorProfileId = await requireProjectProfileId(
      access.userId,
      access.companyId,
    );
    await connectMongo();

    if (!Types.ObjectId.isValid(recordId)) {
      return Response.json(
        { error: "Attendance record not found." },
        { status: 404 },
      );
    }

    const parsedInput = attendanceChangeSchema.parse(await request.json());
    const session = await mongoose.startSession();
    let result: DailyAttendanceMutationResult;
    try {
      const dataAccess: AttendanceDataAccess = {
        async getAttendanceRecord(projectId, attendanceRecordId) {
          const record = await AttendanceRecord.findOne({
            _id: attendanceRecordId,
            projectId,
          })
            .select(
              "_id projectId workerId workDate reviewStatus approvedHours approvedBy approvedAt allocatedPackageHours unallocatedHours attendanceAuditTrail laborCostConsolidation updatedAt shiftLaborAttributions",
            )
            .session(session)
            .lean();
          return record ? toDailyAttendanceRecord(record) : null;
        },
        async getProject(projectId) {
          const project = await Project.findOne({ _id: projectId })
            .select("companyId supervisorId")
            .session(session)
            .lean();
          return project
            ? {
                companyId: project.companyId,
                supervisorId: project.supervisorId,
              }
            : null;
        },
        async hasProjectWorkPackages(projectId, workPackageIds) {
          if (workPackageIds.length === 0) return true;
          const matches = await WorkPackage.find({
            _id: { $in: workPackageIds },
            projectId,
          })
            .select("_id")
            .session(session)
            .lean();
          return matches.length === new Set(workPackageIds).size;
        },
        async saveAttendanceRecord(change) {
          const updated = await AttendanceRecord.findOneAndUpdate(
            {
              _id: change.attendanceRecordId,
              projectId: change.projectId,
              updatedAt: change.expectedUpdatedAt,
            },
            {
              $set: {
                approvedHours: change.approvedHours,
                allocatedPackageHours: change.allocatedPackageHours,
                unallocatedHours: change.unallocatedHours,
                reviewStatus: change.reviewStatus,
                ...(change.shiftLaborAttributions !== undefined && {
                  shiftLaborAttributions: change.shiftLaborAttributions,
                }),
                ...(change.approvedBy !== undefined && {
                  approvedBy: change.approvedBy,
                }),
                ...(change.approvedAt !== undefined && {
                  approvedAt: change.approvedAt,
                }),
                ...(change.invalidateLaborCostConsolidation && {
                  "laborCostConsolidation.status": "needs_review",
                }),
                updatedAt: nextAttendanceUpdatedAt(change.expectedUpdatedAt),
              },
              $push: { attendanceAuditTrail: change.auditEntry },
            },
            { new: true, runValidators: true, session, timestamps: false },
          ).lean();
          return updated ? toDailyAttendanceRecord(updated) : null;
        },
      };

      const mutationInput: DailyAttendanceMutationInput = {
        projectId: access.projectId,
        companyId: access.companyId,
        attendanceRecordId: recordId,
        actorId: access.userId,
        actorProfileId,
        approverRole: "supervisor",
        expectedUpdatedAt: new Date(parsedInput.expectedUpdatedAt),
        reason: parsedInput.reason,
        change:
          parsedInput.action === "approval"
            ? {
                kind: "approval",
                approvedHours: parsedInput.approvedHoursMs,
                ...(parsedInput.allocations && {
                  allocations: parsedInput.allocations,
                }),
                ...(parsedInput.shiftApprovedHours && {
                  shiftApprovedHours: parsedInput.shiftApprovedHours,
                }),
              }
            : parsedInput.action === "allocation"
              ? {
                  kind: "allocation",
                  allocations: parsedInput.allocations,
                }
              : { kind: "rejection" },
      };
      const runner: AtomicTransactionRunner = async <T>(
        callback: () => Promise<T>,
      ): Promise<T> => {
        let transactionResult: T | undefined;
        await session.withTransaction(async () => {
          transactionResult = await callback();
          return transactionResult;
        });
        if (transactionResult === undefined) {
          throw new Error("Attendance transaction returned no result.");
        }
        return transactionResult;
      };
      result = await changeDailyAttendance(mutationInput, runner, dataAccess);
    } finally {
      await session.endSession();
    }

    return responseForMutation(result);
  } catch (error) {
    return attendanceApiError(
      error,
      "Unable to update attendance.",
    );
  }
}
