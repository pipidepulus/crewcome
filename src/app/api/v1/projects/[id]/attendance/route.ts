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

function attendanceRecordKey(workerId: string, workDate: string): string {
  return JSON.stringify([workerId, workDate]);
}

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
    const pageResults = results.slice(0, query.limit);
    const recordPairs = new Map<
      string,
      { workerId: string; workDate: string }
    >();
    for (const record of pageResults) {
      recordPairs.set(attendanceRecordKey(record.workerId, record.workDate), {
        workerId: record.workerId,
        workDate: record.workDate,
      });
    }

    const recordedShifts =
      recordPairs.size === 0
        ? []
        : await AttendanceShift.find({
            projectId: access.projectId,
            status: "closed",
            $or: [...recordPairs.values()].map(({ workerId, workDate }) => ({
              workerId,
              "dailyPortions.workDate": workDate,
            })),
          })
            .select("shiftId workerId dailyPortions")
            .lean();
    const recordPairKeys = new Set(recordPairs.keys());
    const recordedHoursByRecordKey = new Map<
      string,
      { totalMs: number; byShift: Map<string, number> }
    >();
    for (const shift of recordedShifts) {
      for (const portion of shift.dailyPortions ?? []) {
        const key = attendanceRecordKey(shift.workerId, portion.workDate);
        if (!recordPairKeys.has(key)) continue;
        if (!Number.isSafeInteger(portion.durationMs) || portion.durationMs < 0) {
          throw new RangeError("Stored attendance duration is invalid.");
        }

        const recorded = recordedHoursByRecordKey.get(key) ?? {
          totalMs: 0,
          byShift: new Map<string, number>(),
        };
        const totalMs = recorded.totalMs + portion.durationMs;
        const shiftDurationMs =
          (recorded.byShift.get(shift.shiftId) ?? 0) + portion.durationMs;
        if (
          !Number.isSafeInteger(totalMs) ||
          !Number.isSafeInteger(shiftDurationMs)
        ) {
          throw new RangeError("Stored attendance duration exceeds the safe integer range.");
        }
        recorded.totalMs = totalMs;
        recorded.byShift.set(shift.shiftId, shiftDurationMs);
        recordedHoursByRecordKey.set(key, recorded);
      }
    }

    const records = pageResults.map((record) => {
      const recordedHours = recordedHoursByRecordKey.get(
        attendanceRecordKey(record.workerId, record.workDate),
      );
      return {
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
      recordedHoursMs: recordedHours?.totalMs ?? null,
      recordedHoursByShift: recordedHours
        ? [...recordedHours.byShift.entries()]
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([shiftId, durationMs]) => ({ shiftId, durationMs }))
        : [],
      };
    });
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
