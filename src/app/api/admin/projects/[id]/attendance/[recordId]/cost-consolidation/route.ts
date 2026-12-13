import mongoose from "mongoose";
import { z } from "zod";
import connectMongo from "../../../../../../../../lib/connect-mongodb";
import { nextAttendanceUpdatedAt } from "../../../../../../../../lib/attendance-version";
import { AttendanceRecord } from "../../../../../../../../lib/models/attendance-record";
import { WorkPackage } from "../../../../../../../../lib/models/work-package";
import { priceResearchApiError } from "../../../../../../../../lib/price-research-api";
import { projectAccessRepository } from "../../../../../../../../lib/project-access-repository";
import { requireProjectAccess } from "../../../../../../../../lib/project-auth";
import { calculateActualLaborCostUsd } from "../../../../../../../../services/project-cost-report";

const moneySchema = z
  .number()
  .finite()
  .min(0)
  .refine(
    (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8,
    "Currency values may have no more than two decimal places.",
  );

const consolidationInputSchema = z
  .object({
    expectedUpdatedAt: z.string().datetime(),
    reason: z.string().trim().min(1).max(500),
    packageCosts: z.array(
      z.object({
        workPackageId: z.string().regex(/^[a-f\d]{24}$/i),
        costUsd: moneySchema,
      }),
    ),
    unallocatedCostUsd: moneySchema,
  })
  .superRefine((input, context) => {
    const packageIds = input.packageCosts.map(
      ({ workPackageId }) => workPackageId,
    );
    if (new Set(packageIds).size !== packageIds.length) {
      context.addIssue({
        code: "custom",
        message: "Each work package can appear only once.",
        path: ["packageCosts"],
      });
    }
  });

type ConsolidationResult = {
  status: number;
  body: unknown;
};

function errorResult(status: number, error: string): ConsolidationResult {
  return { status, body: { error } };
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
      ["admin"],
      projectAccessRepository,
    );
    await connectMongo();

    if (!/^[a-f\d]{24}$/i.test(recordId)) {
      return Response.json(
        { error: "Attendance record not found." },
        { status: 404 },
      );
    }

    const input = consolidationInputSchema.parse(await request.json());
    const session = await mongoose.startSession();
    let result: ConsolidationResult;
    try {
      result = await session.withTransaction(
        async (): Promise<ConsolidationResult> => {
        const existing = await AttendanceRecord.findOne({
          _id: recordId,
          projectId: access.projectId,
        })
          .session(session)
          .lean();
        if (!existing) {
          return errorResult(404, "Attendance record not found.");
        }

        if (
          existing.updatedAt.getTime() !==
          new Date(input.expectedUpdatedAt).getTime()
        ) {
          return errorResult(
            409,
            "Attendance record changed since it was opened. Reload and try again.",
          );
        }

        const allocations = existing.allocatedPackageHours ?? [];
        if (
          allocations.some(
            ({ durationMs }) =>
              !Number.isSafeInteger(durationMs) || durationMs < 0,
          ) ||
          !Number.isSafeInteger(existing.unallocatedHours) ||
          existing.unallocatedHours < 0
        ) {
          return errorResult(
            409,
            "Attendance hours are invalid and cannot be consolidated.",
          );
        }
        const allocatedHours = allocations.reduce(
          (total, allocation) => total + allocation.durationMs,
          0,
        );
        if (allocatedHours + existing.unallocatedHours !== existing.approvedHours) {
          return errorResult(
            409,
            "Attendance hours must reconcile before costs can be consolidated.",
          );
        }

        const actualCost = calculateActualLaborCostUsd([
          {
            approvedHoursMs: existing.approvedHours,
            shiftLaborAttributions: existing.shiftLaborAttributions ?? [],
          },
        ]);
        if (actualCost.status !== "available") {
          return errorResult(
            400,
            "Complete shift-rate attribution is required before costs can be consolidated.",
          );
        }

        const allocatedPackageIds = [
          ...new Set(
            allocations
              .filter(({ durationMs }) => durationMs > 0)
              .map(({ workPackageId }) => workPackageId),
          ),
        ];
        const submittedPackageIds = input.packageCosts.map(
          ({ workPackageId }) => workPackageId,
        );
        if (
          allocatedPackageIds.length !== submittedPackageIds.length ||
          allocatedPackageIds.some(
            (workPackageId) => !submittedPackageIds.includes(workPackageId),
          )
        ) {
          return errorResult(
            400,
            "Provide one cost amount for each work package with allocated hours.",
          );
        }
        if (existing.unallocatedHours === 0 && input.unallocatedCostUsd !== 0) {
          return errorResult(
            400,
            "Unallocated cost must be zero when there are no unallocated hours.",
          );
        }

        const projectPackages =
          allocatedPackageIds.length === 0
            ? []
            : await WorkPackage.find({
                _id: { $in: allocatedPackageIds },
                projectId: access.projectId,
              })
                .session(session)
                .lean();
        if (projectPackages.length !== allocatedPackageIds.length) {
          return errorResult(
            400,
            "Every allocated work package must belong to this project.",
          );
        }

        const submittedCostCents =
          input.packageCosts.reduce(
            (total, { costUsd }) => total + Math.round(costUsd * 100),
            0,
          ) + Math.round(input.unallocatedCostUsd * 100);
        const actualCostCents = Math.round(actualCost.totalCostUsd * 100);
        if (submittedCostCents !== actualCostCents) {
          return errorResult(
            400,
            "Package and unallocated costs must equal the shift-derived daily cost.",
          );
        }

        const current = {
          totalCostUsd: actualCost.totalCostUsd,
          packageCosts: input.packageCosts.map(({ workPackageId, costUsd }) => ({
            workPackageId,
            costUsd: Math.round(costUsd * 100) / 100,
          })),
          unallocatedCostUsd:
            Math.round(input.unallocatedCostUsd * 100) / 100,
        };
        const now = new Date();
        const previous = existing.laborCostConsolidation?.current;
        const auditEntry = {
          ...(previous ? { previous } : {}),
          updated: current,
          byAdminId: access.userId,
          at: now,
          reason: input.reason,
        };
        const laborCostConsolidation = {
          status: "confirmed" as const,
          current,
          auditTrail: [
            ...(existing.laborCostConsolidation?.auditTrail ?? []),
            auditEntry,
          ],
        };
        const updatedRecord = await AttendanceRecord.findOneAndUpdate(
          {
            _id: recordId,
            projectId: access.projectId,
            updatedAt: existing.updatedAt,
          },
          {
            $set: {
              laborCostConsolidation,
              updatedAt: nextAttendanceUpdatedAt(existing.updatedAt),
            },
          },
          { new: true, runValidators: true, session, timestamps: false },
        ).lean();
        if (!updatedRecord) {
          return errorResult(
            409,
            "Attendance record changed while you were saving. Reload and try again.",
          );
        }

        return { status: 200, body: updatedRecord };
      });
    } finally {
      await session.endSession();
    }

    return Response.json(result.body, { status: result.status });
  } catch (error) {
    return priceResearchApiError(
      error,
      "Unable to consolidate attendance labor costs.",
    );
  }
}
