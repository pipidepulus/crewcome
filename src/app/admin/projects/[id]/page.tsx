import { notFound } from "next/navigation";
import { AdminProjectWorkspace } from "../../../../components/admin/admin-project-workspace";
import type { AdminProjectWorkspaceData } from "../../../../components/admin/admin-project-workspace";
import { projectAccessRepository } from "../../../../lib/project-access-repository";
import connectToDatabase from "../../../../lib/connect-mongodb";
import { AttendanceRecord } from "../../../../lib/models/attendance-record";
import { Project } from "../../../../lib/models/project";
import { WorkPackage } from "../../../../lib/models/work-package";
import { requirePageProjectAccess } from "../../../../lib/page-auth";
import {
  calculateActualLaborCostUsd,
  calculatePlannedLaborCostUsd,
  buildProjectCostReport,
} from "../../../../services/project-cost-report";

export const dynamic = "force-dynamic";

export default async function AdminProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const access = await requirePageProjectAccess(
    id,
    ["admin"],
    projectAccessRepository,
  );
  await connectToDatabase();

  const project = await Project.findOne({
    _id: access.projectId,
    companyId: access.companyId,
  }).lean();
  if (!project) notFound();

  const [workPackageDocuments, attendanceDocuments] = await Promise.all([
    WorkPackage.find({ projectId: access.projectId }).lean(),
    AttendanceRecord.find({ projectId: access.projectId }).lean(),
  ]);
  const now = new Date();
  const report = buildProjectCostReport({
    project: {
      id: project._id,
      name: project.name,
      code: project.code,
      status: project.status,
      timeZone: project.timeZone,
      laborRatesUsd: project.laborRatesUsd,
    },
    workPackages: workPackageDocuments.map(
      ({ primaryWorkerType, targetHours }) => ({
        primaryWorkerType,
        targetLaborHours: targetHours,
      }),
    ),
    attendanceRecords: attendanceDocuments.map(
      ({ workDate, approvedHours, shiftLaborAttributions }) => ({
        workDate,
        approvedHours,
        shiftLaborAttributions,
      }),
    ),
    now,
  });

  const packageCostState = new Map<
    string,
    { totalCostUsd: number; hasAllocation: boolean; needsReview: boolean }
  >();
  for (const record of attendanceDocuments) {
    for (const allocation of record.allocatedPackageHours) {
      if (allocation.durationMs <= 0) continue;
      const state = packageCostState.get(allocation.workPackageId) ?? {
        totalCostUsd: 0,
        hasAllocation: false,
        needsReview: false,
      };
      state.hasAllocation = true;
      const consolidation = record.laborCostConsolidation;
      if (consolidation?.status !== "confirmed") {
        state.needsReview = true;
      } else {
        const cost = consolidation.current.packageCosts.find(
          (entry) => entry.workPackageId === allocation.workPackageId,
        );
        if (cost) {
          state.totalCostUsd += cost.costUsd;
        } else {
          state.needsReview = true;
        }
      }
      packageCostState.set(allocation.workPackageId, state);
    }
  }

  const workPackages: AdminProjectWorkspaceData["workPackages"] =
    workPackageDocuments.map((workPackage) => {
      const actualCost = packageCostState.get(workPackage._id.toString());
      return {
        id: workPackage._id.toString(),
        name: workPackage.name,
        unit: workPackage.unit,
        plannedQuantity: workPackage.plannedQuantity,
        targetHours: workPackage.targetHours,
        primaryWorkerType: workPackage.primaryWorkerType,
        plannedCost: calculatePlannedLaborCostUsd(
          [
            {
              primaryWorkerType: workPackage.primaryWorkerType,
              targetLaborHours: workPackage.targetHours,
            },
          ],
          project.laborRatesUsd,
        ),
        actualCost:
          actualCost?.hasAllocation && !actualCost.needsReview
            ? {
                status: "available",
                totalCostUsd: actualCost.totalCostUsd,
              }
            : {
                status: "unavailable",
                reason: actualCost?.needsReview
                  ? "needs_review"
                  : "no_confirmed_allocation",
              },
      };
    });

  const attendance: AdminProjectWorkspaceData["attendance"] =
    attendanceDocuments.map((record) => {
      const currentConsolidation = record.laborCostConsolidation;
      return {
        id: record._id.toString(),
        workerId: record.workerId,
        isSupervisor: record.workerId === project.supervisorId,
        workDate: record.workDate,
        approvedHours: record.approvedHours,
        allocatedHours: record.allocatedPackageHours.reduce(
          (total, allocation) => total + allocation.durationMs,
          0,
        ),
        unallocatedHours: record.unallocatedHours,
        allocatedPackageHours: record.allocatedPackageHours.map(
          ({ workPackageId, durationMs }) => ({
            workPackageId,
            durationMs,
          }),
        ),
        updatedAt: record.updatedAt.toISOString(),
        shiftCost: calculateActualLaborCostUsd([
          {
            approvedHoursMs: record.approvedHours,
            shiftLaborAttributions: record.shiftLaborAttributions ?? [],
          },
        ]),
        ...(currentConsolidation
          ? {
              currentConsolidation: {
                status: currentConsolidation.status,
                packageCosts: currentConsolidation.current.packageCosts,
                unallocatedCostUsd:
                  currentConsolidation.current.unallocatedCostUsd,
              },
            }
          : {}),
        gpsFlags: record.gpsFlags ?? [],
      };
    });
  const gpsPins: AdminProjectWorkspaceData["gpsPins"] = attendanceDocuments
    .flatMap((record) =>
      (record.gpsFlags ?? []).map((flag, index) => ({
        id: `${record._id.toString()}-${index}`,
        longitude: flag.lng,
        latitude: flag.lat,
        status:
          flag.lowAccuracy && flag.outsidePerimeter
            ? "alert"
            : flag.lowAccuracy || flag.outsidePerimeter
              ? "review"
              : "clear",
      })),
    );

  return (
    <AdminProjectWorkspace
      project={{
        id: project._id,
        name: project.name,
        code: project.code,
        status: project.status,
        isDemoSeed: project.isDemoSeed,
        usZipCode: project.usZipCode,
        usStateCode: project.usStateCode,
        timeZone: project.timeZone,
        supervisorId: project.supervisorId,
        assignedWorkerIds: project.assignedWorkerIds,
        geofence: project.geofence,
      }}
      report={report}
      workPackages={workPackages}
      attendance={attendance}
      gpsPins={gpsPins}
    />
  );
}
