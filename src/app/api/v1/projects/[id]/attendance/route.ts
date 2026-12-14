import { Types, type QueryFilter } from "mongoose";
import connectMongo from "../../../../../../lib/connect-mongodb";
import { AttendanceRecord } from "../../../../../../lib/models/attendance-record";
import type { AttendanceRecordDocument } from "../../../../../../lib/models/attendance-record";
import { AttendanceShift } from "../../../../../../lib/models/attendance-shift";
import { projectAccessRepository } from "../../../../../../lib/project-access-repository";
import { requireProjectAccess } from "../../../../../../lib/project-auth";
import { attendanceApiError } from "../../../../../../lib/attendance-api";
import { requireProjectProfileId } from "../../../../../../lib/production-report-api";
import { attendanceListQuerySchema } from "../../../../../../lib/attendance-validation";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const access = await requireProjectAccess(
      id,
      ["supervisor"],
      projectAccessRepository,
    );
    const supervisorProfileId = await requireProjectProfileId(
      access.userId,
      access.companyId,
    );
    await connectMongo();

    const query = attendanceListQuerySchema.parse(
      Object.fromEntries(new URL(request.url).searchParams.entries()),
    );
    const filter: QueryFilter<AttendanceRecordDocument> = {
      projectId: access.projectId,
      workerId: { $ne: supervisorProfileId },
    };
    if (query.workDate) filter.workDate = query.workDate;
    if (query.cursor) filter._id = { $lt: new Types.ObjectId(query.cursor) };

    const [results, reviewShifts] = await Promise.all([
      AttendanceRecord.find(filter)
        .select(
          "_id projectId workerId workDate checkIn checkOut reviewStatus approvedHours approvedBy approvedAt allocatedPackageHours shiftLaborAttributions unallocatedHours gpsFlags clockReviewSignals attendanceAuditTrail updatedAt",
        )
        .sort({ _id: -1 })
        .limit(query.limit + 1)
        .lean(),
      AttendanceShift.find({
        projectId: access.projectId,
        workerId: { $ne: supervisorProfileId },
        status: "needs_review",
      })
        .sort({ updatedAt: -1 })
        .limit(10)
        .select(
          "shiftId workerId status timeZone checkIn checkOut updatedAt",
        )
        .lean(),
    ]);
    const hasMore = results.length > query.limit;
    const records = results.slice(0, query.limit).map((record) => ({
      id: record._id.toString(),
      projectId: record.projectId,
      workerId: record.workerId,
      workDate: record.workDate,
      ...(record.checkIn && { checkIn: record.checkIn }),
      ...(record.checkOut && { checkOut: record.checkOut }),
      reviewStatus:
        record.reviewStatus ??
        (record.approvedHours > 0 ? "approved" : "pending"),
      approvedHours: record.approvedHours,
      approvedBy: record.approvedBy,
      ...(record.approvedAt && { approvedAt: record.approvedAt }),
      allocatedPackageHours: record.allocatedPackageHours ?? [],
      shiftLaborAttributions: record.shiftLaborAttributions ?? [],
      unallocatedHours: record.unallocatedHours,
      gpsFlags: record.gpsFlags ?? [],
      clockReviewSignals: record.clockReviewSignals ?? [],
      attendanceAuditTrail: record.attendanceAuditTrail ?? [],
      updatedAt: record.updatedAt,
    }));
    const nextCursor =
      hasMore && records.length > 0
        ? records[records.length - 1].id
        : null;

    return Response.json({
      records,
      reviewShifts: reviewShifts.map((shift) => ({
        shiftId: shift.shiftId,
        workerId: shift.workerId,
        status: shift.status,
        ...(shift.timeZone && { timeZone: shift.timeZone }),
        checkIn: shift.checkIn,
        ...(shift.checkOut && { checkOut: shift.checkOut }),
        updatedAt: shift.updatedAt,
      })),
      hasMore,
      nextCursor,
    });
  } catch (error) {
    return attendanceApiError(
      error,
      "Unable to retrieve attendance records.",
    );
  }
}
