import mongoose from "mongoose";
import connectMongo from "../../../../../../../lib/connect-mongodb";
import { AttendanceRecord } from "../../../../../../../lib/models/attendance-record";
import { AttendanceShift } from "../../../../../../../lib/models/attendance-shift";
import type {
  AttendanceShiftSnapshot,
  RawAttendancePunch,
} from "../../../../../../../lib/models/attendance-shift";
import { Project } from "../../../../../../../lib/models/project";
import { UserProfile } from "../../../../../../../lib/models/user-profile";
import { nextAttendanceUpdatedAt } from "../../../../../../../lib/attendance-version";
import { attendanceApiError } from "../../../../../../../lib/attendance-api";
import { attendancePunchSchema } from "../../../../../../../lib/attendance-punch-validation";
import { projectAccessRepository } from "../../../../../../../lib/project-access-repository";
import { requireProjectAccess } from "../../../../../../../lib/project-auth";
import { requireProjectProfileId } from "../../../../../../../lib/production-report-api";
import {
  submitAttendancePunch,
  type AttendancePunchDataAccess,
  type AttendancePunchInput,
  type AttendancePunchResult,
} from "../../../../../../../services/attendance-punch-service";
import type { AtomicTransactionRunner } from "../../../../../../../services/attendance-service";

function toShiftSnapshot(
  shift: AttendanceShiftSnapshot,
): AttendanceShiftSnapshot {
  return {
    shiftId: shift.shiftId,
    projectId: shift.projectId,
    workerId: shift.workerId,
    status: shift.status,
    ...(shift.timeZone && { timeZone: shift.timeZone }),
    ...(shift.timeZoneEffectiveAt && {
      timeZoneEffectiveAt: shift.timeZoneEffectiveAt,
    }),
    ...(shift.workerType && { workerType: shift.workerType }),
    ...(shift.rateUsd !== undefined && { rateUsd: shift.rateUsd }),
    ...(shift.rateEffectiveAt && { rateEffectiveAt: shift.rateEffectiveAt }),
    checkIn: shift.checkIn,
    ...(shift.checkOut && { checkOut: shift.checkOut }),
    dailyPortions: shift.dailyPortions ?? [],
    createdAt: shift.createdAt,
    updatedAt: shift.updatedAt,
  };
}

function shiftResponse(shift: AttendanceShiftSnapshot) {
  return {
    shiftId: shift.shiftId,
    status: shift.status,
    ...(shift.timeZone && { timeZone: shift.timeZone }),
    checkIn: {
      capturedAt: shift.checkIn.capturedAt,
      serverReceivedAt: shift.checkIn.serverReceivedAt,
      syncedOffline: shift.checkIn.syncedOffline ?? false,
      clockReviewSignals: shift.checkIn.clockReviewSignals,
    },
    ...(shift.checkOut && {
      checkOut: {
        capturedAt: shift.checkOut.capturedAt,
        serverReceivedAt: shift.checkOut.serverReceivedAt,
        syncedOffline: shift.checkOut.syncedOffline ?? false,
        clockReviewSignals: shift.checkOut.clockReviewSignals,
      },
    }),
    dailyPortions: shift.dailyPortions,
    updatedAt: shift.updatedAt,
  };
}

function responseForPunch(result: AttendancePunchResult): Response {
  if (result.success) {
    return Response.json(
      { duplicate: result.duplicate, shift: shiftResponse(result.shift) },
      { status: result.duplicate ? 200 : 201 },
    );
  }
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

function duplicateKey(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

async function submitInTransaction(
  input: AttendancePunchInput,
  now: () => Date,
): Promise<AttendancePunchResult> {
  const session = await mongoose.startSession();
  try {
    let result: AttendancePunchResult | undefined;
    const dataAccess: AttendancePunchDataAccess = {
      async getProject(projectId) {
        const project = await Project.findOne({
          _id: projectId,
          companyId: input.companyId,
        })
          .select(
            "_id companyId geofence gpsAccuracyThresholdMeters timeZoneHistory laborRateHistory",
          )
          .session(session)
          .lean();
        return project
          ? {
              id: project._id,
              companyId: project.companyId,
              geofence: project.geofence,
              gpsAccuracyThresholdMeters: project.gpsAccuracyThresholdMeters,
              timeZoneHistory: project.timeZoneHistory ?? [],
              laborRateHistory: project.laborRateHistory ?? [],
            }
          : null;
      },
      async getWorkerProfile(clerkUserId, companyId) {
        const profile = await UserProfile.findOne({
          clerkUserId,
          companyId,
          role: "worker",
        })
          .select("_id workerType")
          .session(session)
          .lean();
        return profile
          ? {
              id: profile._id.toString(),
              ...(profile.workerType && { workerType: profile.workerType }),
            }
          : null;
      },
      async findShift(projectId, workerId, shiftId) {
        const shift = await AttendanceShift.findOne({
          projectId,
          workerId,
          shiftId,
        })
          .session(session)
          .lean();
        return shift ? toShiftSnapshot(shift) : null;
      },
      async findShiftBySubmissionId(projectId, workerId, submissionId) {
        const shift = await AttendanceShift.findOne({
          projectId,
          workerId,
          $or: [
            { "checkIn.submissionId": submissionId },
            { "checkOut.submissionId": submissionId },
          ],
        })
          .session(session)
          .lean();
        return shift ? toShiftSnapshot(shift) : null;
      },
      async findOpenShift(projectId, workerId) {
        const shift = await AttendanceShift.findOne({
          projectId,
          workerId,
          status: "open",
        })
          .session(session)
          .lean();
        return shift ? toShiftSnapshot(shift) : null;
      },
      async createShift(shift) {
        const [created] = await AttendanceShift.create([shift], { session });
        return toShiftSnapshot(created.toObject());
      },
      async completeShift(change) {
        const updatedShift = await AttendanceShift.findOneAndUpdate(
          {
            projectId: change.projectId,
            workerId: change.workerId,
            shiftId: change.shiftId,
            status: "open",
            updatedAt: change.expectedUpdatedAt,
          },
          {
            $set: {
              status: change.status,
              checkOut: change.checkOut,
              dailyPortions: change.dailyPortions,
              updatedAt: change.updatedAt,
            },
          },
          { new: true, runValidators: true, session, timestamps: false },
        ).lean();
        if (!updatedShift) return null;

        for (const dailyRecord of change.dailyRecords) {
          const current = await AttendanceRecord.findOne({
            projectId: change.projectId,
            workerId: change.workerId,
            workDate: dailyRecord.workDate,
          })
            .select("updatedAt")
            .session(session)
            .lean();
          const updatedAt = nextAttendanceUpdatedAt(
            current?.updatedAt ?? change.updatedAt,
          );
          await AttendanceRecord.findOneAndUpdate(
            {
              projectId: change.projectId,
              workerId: change.workerId,
              workDate: dailyRecord.workDate,
            },
            {
              $setOnInsert: {
                approvedHours: 0,
                approvedBy: "",
                reviewStatus: "pending",
                allocatedPackageHours: [],
                unallocatedHours: 0,
                shiftLaborAttributions: [],
                gpsFlags: [],
                clockReviewSignals: [],
                rawPunchPreserved: true,
                createdAt: change.updatedAt,
              },
              $set: {
                updatedAt,
              },
              $push: {
                ...(dailyRecord.shiftLaborAttribution && {
                  shiftLaborAttributions: dailyRecord.shiftLaborAttribution,
                }),
                gpsFlags: { $each: dailyRecord.gpsFlags },
                clockReviewSignals: { $each: dailyRecord.clockReviewSignals },
              },
              ...(dailyRecord.checkIn && {
                $min: { checkIn: dailyRecord.checkIn },
              }),
              ...(dailyRecord.checkOut && {
                $max: { checkOut: dailyRecord.checkOut },
              }),
            },
            {
              upsert: true,
              new: true,
              runValidators: true,
              session,
              timestamps: false,
            },
          );
        }

        return toShiftSnapshot(updatedShift);
      },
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
        throw new Error("Attendance punch transaction returned no result.");
      }
      return transactionResult;
    };
    result = await submitAttendancePunch(input, runner, dataAccess, { now });
    return result;
  } finally {
    await session.endSession();
  }
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const access = await requireProjectAccess(
      id,
      ["worker"],
      projectAccessRepository,
    );
    const workerId = await requireProjectProfileId(
      access.userId,
      access.companyId,
    );
    await connectMongo();

    const [openShift, reviewShifts] = await Promise.all([
      AttendanceShift.findOne({
        projectId: access.projectId,
        workerId,
        status: "open",
      })
        .lean()
        .then((shift) => (shift ? toShiftSnapshot(shift) : null)),
      AttendanceShift.find({
        projectId: access.projectId,
        workerId,
        status: "needs_review",
      })
        .sort({ updatedAt: -1 })
        .limit(10)
        .lean()
        .then((shifts) => shifts.map(toShiftSnapshot)),
    ]);

    return Response.json({
      serverTime: new Date().toISOString(),
      openShift: openShift ? shiftResponse(openShift) : null,
      reviewShifts: reviewShifts.map(shiftResponse),
    });
  } catch (error) {
    return attendanceApiError(error, "Unable to retrieve attendance punches.");
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const access = await requireProjectAccess(
      id,
      ["worker"],
      projectAccessRepository,
    );
    await requireProjectProfileId(access.userId, access.companyId);
    await connectMongo();

    const payload = attendancePunchSchema.parse(await request.json());
    const input: AttendancePunchInput = {
      projectId: access.projectId,
      companyId: access.companyId,
      actorId: access.userId,
      action: payload.action,
      shiftId: payload.shiftId,
      submissionId: payload.submissionId,
      capturedAt: new Date(payload.capturedAt),
      ...(payload.syncedOffline !== undefined && {
        syncedOffline: payload.syncedOffline,
      }),
      gps: {
        lat: payload.gps.lat,
        lng: payload.gps.lng,
        accuracyMeters: payload.gps.accuracyMeters,
        deviceCapturedAt: new Date(payload.gps.deviceCapturedAt),
      },
      ...(payload.note !== undefined && { note: payload.note }),
      ...(payload.clockComparison && {
        clockComparison: {
          serverTime: new Date(payload.clockComparison.serverTime),
          clientRequestAt: new Date(payload.clockComparison.clientRequestAt),
          clientResponseAt: new Date(payload.clockComparison.clientResponseAt),
        },
      }),
    };

    try {
      return responseForPunch(
        await submitInTransaction(input, () => new Date()),
      );
    } catch (error) {
      if (!duplicateKey(error)) throw error;
      return responseForPunch(
        await submitInTransaction(input, () => new Date()),
      );
    }
  } catch (error) {
    return attendanceApiError(error, "Unable to submit the attendance punch.");
  }
}
