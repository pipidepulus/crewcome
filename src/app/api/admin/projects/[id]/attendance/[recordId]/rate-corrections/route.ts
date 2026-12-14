import { z } from "zod";
import { priceResearchApiError } from "../../../../../../../../lib/price-research-api";
import connectMongo from "../../../../../../../../lib/connect-mongodb";
import { nextAttendanceUpdatedAt } from "../../../../../../../../lib/attendance-version";
import { AttendanceRecord } from "../../../../../../../../lib/models/attendance-record";
import { projectAccessRepository } from "../../../../../../../../lib/project-access-repository";
import { requireProjectAccess } from "../../../../../../../../lib/project-auth";
import { WORKER_TYPES, type WorkerType } from "../../../../../../../../lib/worker-types";

const correctionSchema = z.object({
  expectedUpdatedAt: z.string().datetime(),
  shiftId: z.string().trim().min(1).max(128),
  workerType: z.enum(WORKER_TYPES),
  rateUsd: z.number().finite().positive(),
  rateEffectiveAt: z.string().datetime(),
  reason: z.string().trim().min(1).max(500),
});

type RouteParams = {
  params: Promise<{ id: string; recordId: string }>;
};

type RateCorrectionRecord = {
  updatedAt: Date;
  shiftLaborAttributions?: Array<{
    shiftId: string;
    approvedHoursMs: number;
    workerType: WorkerType;
    rateUsd: number;
    rateEffectiveAt: Date;
    shiftStartedAt: Date;
  }>;
  laborCostConsolidation?: {
    status: "confirmed" | "needs_review";
  } | null;
  laborRateCorrections?: Array<{
    shiftId: string;
    previous: {
      workerType: WorkerType;
      rateUsd: number;
      rateEffectiveAt: Date;
    };
    updated: {
      workerType: WorkerType;
      rateUsd: number;
      rateEffectiveAt: Date;
    };
    byAdminId: string;
    at: Date;
    reason: string;
  }>;
};

function serializeRateCorrectionRecord(record: RateCorrectionRecord) {
  return {
    updatedAt: record.updatedAt.toISOString(),
    shiftLaborAttributions: (record.shiftLaborAttributions ?? []).map(
      (attribution) => ({
        ...attribution,
        rateEffectiveAt: attribution.rateEffectiveAt.toISOString(),
        shiftStartedAt: attribution.shiftStartedAt.toISOString(),
      }),
    ),
    laborCostConsolidationStatus:
      record.laborCostConsolidation?.status ?? null,
    laborRateCorrections: (record.laborRateCorrections ?? []).map(
      (correction) => ({
        ...correction,
        previous: {
          ...correction.previous,
          rateEffectiveAt: correction.previous.rateEffectiveAt.toISOString(),
        },
        updated: {
          ...correction.updated,
          rateEffectiveAt: correction.updated.rateEffectiveAt.toISOString(),
        },
        at: correction.at.toISOString(),
      }),
    ),
  };
}

async function findAdminAttendanceRecord(id: string, recordId: string) {
  const access = await requireProjectAccess(
    id,
    ["admin"],
    projectAccessRepository,
  );
  await connectMongo();

  const record = await AttendanceRecord.findOne({
    _id: recordId,
    projectId: access.projectId,
  }).lean();

  return { access, record };
}

export async function GET(
  _request: Request,
  { params }: RouteParams,
): Promise<Response> {
  try {
    const { id, recordId } = await params;
    const { record } = await findAdminAttendanceRecord(id, recordId);

    if (!record) {
      return Response.json(
        { error: "Attendance record not found." },
        { status: 404 },
      );
    }

    return Response.json(serializeRateCorrectionRecord(record), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return priceResearchApiError(
      error,
      "Unable to retrieve historical shift rates.",
    );
  }
}

export async function PATCH(
  request: Request,
  { params }: RouteParams,
): Promise<Response> {
  try {
    const { id, recordId } = await params;
    const input = correctionSchema.parse(await request.json());
    const expectedUpdatedAt = new Date(input.expectedUpdatedAt);
    const rateEffectiveAt = new Date(input.rateEffectiveAt);
    const { access, record } = await findAdminAttendanceRecord(id, recordId);

    if (!record) {
      return Response.json(
        { error: "Attendance record not found." },
        { status: 404 },
      );
    }

    if (record.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
      return Response.json(
        { error: "The attendance record changed. Refresh and try again." },
        { status: 409 },
      );
    }

    const matchingShifts = (record.shiftLaborAttributions ?? []).filter(
      ({ shiftId }) => shiftId === input.shiftId,
    );
    if (matchingShifts.length === 0) {
      return Response.json(
        { error: "Shift rate attribution not found." },
        { status: 404 },
      );
    }
    if (matchingShifts.length > 1) {
      return Response.json(
        { error: "Shift rate attribution is ambiguous." },
        { status: 409 },
      );
    }

    const previous = matchingShifts[0];
    if (!previous) {
      return Response.json(
        { error: "Shift rate attribution not found." },
        { status: 404 },
      );
    }
    if (rateEffectiveAt.getTime() > previous.shiftStartedAt.getTime()) {
      return Response.json(
        { error: "A corrected rate must be effective by shift start." },
        { status: 400 },
      );
    }

    if (
      previous.workerType === input.workerType &&
      previous.rateUsd === input.rateUsd &&
      previous.rateEffectiveAt.getTime() === rateEffectiveAt.getTime()
    ) {
      return Response.json(
        { error: "The correction must change the stored shift rate." },
        { status: 400 },
      );
    }

    const at = new Date();
    const update = {
      $set: {
        "shiftLaborAttributions.$[shift].workerType": input.workerType,
        "shiftLaborAttributions.$[shift].rateUsd": input.rateUsd,
        "shiftLaborAttributions.$[shift].rateEffectiveAt": rateEffectiveAt,
        ...(record.laborCostConsolidation?.status === "confirmed"
          ? { "laborCostConsolidation.status": "needs_review" as const }
          : {}),
        updatedAt: nextAttendanceUpdatedAt(expectedUpdatedAt),
      },
      $push: {
        laborRateCorrections: {
          shiftId: input.shiftId,
          previous: {
            workerType: previous.workerType,
            rateUsd: previous.rateUsd,
            rateEffectiveAt: previous.rateEffectiveAt,
          },
          updated: {
            workerType: input.workerType,
            rateUsd: input.rateUsd,
            rateEffectiveAt,
          },
          byAdminId: access.userId,
          at,
          reason: input.reason,
        },
      },
    };

    const updatedRecord = await AttendanceRecord.findOneAndUpdate(
      {
        _id: recordId,
        projectId: access.projectId,
        updatedAt: expectedUpdatedAt,
        "shiftLaborAttributions.shiftId": input.shiftId,
      },
      update,
      {
        new: true,
        runValidators: true,
        arrayFilters: [{ "shift.shiftId": input.shiftId }],
        timestamps: false,
      },
    ).lean();

    if (!updatedRecord) {
      return Response.json(
        { error: "The attendance record changed. Refresh and try again." },
        { status: 409 },
      );
    }

    return Response.json(serializeRateCorrectionRecord(updatedRecord), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return priceResearchApiError(
      error,
      "Unable to correct the historical shift rate.",
    );
  }
}
