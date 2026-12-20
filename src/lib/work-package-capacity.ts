import { calendarDateSchema } from "./work-package-validation";
import type { WorkerType } from "./worker-types";

export interface WorkPackageLaborAssignment {
  workerId: string;
  workDate: string;
  plannedHours: number;
}

export interface WorkPackageLaborPlan {
  id: string;
  name: string;
  targetHours: number;
  primaryWorkerType?: WorkerType;
  laborSchedule?: readonly WorkPackageLaborAssignment[];
}

export interface WorkPackagePlanWorker {
  id: string;
  trade?: WorkerType;
  workerType?: WorkerType;
}

export type WorkPackageLaborPlanIssue =
  | {
      code: "package-under-scheduled";
      packageId: string;
      targetHours: number;
      scheduledHours: number;
      remainingHours: number;
    }
  | {
      code: "missing-primary-worker-type";
      packageId: string;
    }
  | {
      code: "worker-not-found" | "worker-not-assigned";
      packageId: string;
      workerId: string;
      workDate: string;
    }
  | {
      code: "worker-type-mismatch";
      packageId: string;
      workerId: string;
      workDate: string;
      expectedWorkerType: WorkerType;
      actualWorkerType?: WorkerType;
    }
  | {
      code: "invalid-work-date" | "invalid-planned-hours";
      packageId: string;
      workerId: string;
      workDate: string;
    }
  | {
      code: "daily-capacity-exceeded";
      workerId: string;
      workDate: string;
      scheduledHours: number;
      maxDailyHoursPerWorker: number;
      packageIds: string[];
    };

function getHoursTolerance(
  first: number,
  second: number,
  additionCount: number,
): number {
  const scale = Math.max(
    Math.abs(first),
    Math.abs(second),
    Number.MIN_VALUE,
  );
  return Number.EPSILON * scale * (additionCount + 1);
}

export function getWorkPackageLaborPlanIssues({
  workPackages,
  workers,
  assignedWorkerIds,
  maxDailyHoursPerWorker,
}: {
  workPackages: readonly WorkPackageLaborPlan[];
  workers: readonly WorkPackagePlanWorker[];
  assignedWorkerIds: readonly string[];
  maxDailyHoursPerWorker: number;
}): WorkPackageLaborPlanIssue[] {
  const issues: WorkPackageLaborPlanIssue[] = [];
  const workerById = new Map(workers.map((worker) => [worker.id, worker]));
  const assignedIds = new Set(assignedWorkerIds);
  const dailyHoursByWorker = new Map<
    string,
    {
      workerId: string;
      workDate: string;
      scheduledHours: number;
      assignmentCount: number;
      packageIds: Set<string>;
    }
  >();

  for (const workPackage of workPackages) {
    let scheduledHours = 0;
    let assignmentCount = 0;
    const laborSchedule = workPackage.laborSchedule ?? [];

    for (const assignment of laborSchedule) {
      if (!calendarDateSchema.safeParse(assignment.workDate).success) {
        issues.push({
          code: "invalid-work-date",
          packageId: workPackage.id,
          workerId: assignment.workerId,
          workDate: assignment.workDate,
        });
        continue;
      }

      if (
        !Number.isFinite(assignment.plannedHours) ||
        assignment.plannedHours <= 0
      ) {
        issues.push({
          code: "invalid-planned-hours",
          packageId: workPackage.id,
          workerId: assignment.workerId,
          workDate: assignment.workDate,
        });
        continue;
      }

      const worker = workerById.get(assignment.workerId);
      if (!worker) {
        issues.push({
          code: "worker-not-found",
          packageId: workPackage.id,
          workerId: assignment.workerId,
          workDate: assignment.workDate,
        });
        continue;
      }

      if (!assignedIds.has(assignment.workerId)) {
        issues.push({
          code: "worker-not-assigned",
          packageId: workPackage.id,
          workerId: assignment.workerId,
          workDate: assignment.workDate,
        });
        continue;
      }

      const dailyKey = `${assignment.workerId}:${assignment.workDate}`;
      const dailyPlan = dailyHoursByWorker.get(dailyKey) ?? {
        workerId: assignment.workerId,
        workDate: assignment.workDate,
        scheduledHours: 0,
        assignmentCount: 0,
        packageIds: new Set<string>(),
      };
      dailyPlan.scheduledHours += assignment.plannedHours;
      dailyPlan.assignmentCount += 1;
      dailyPlan.packageIds.add(workPackage.id);
      dailyHoursByWorker.set(dailyKey, dailyPlan);

      const actualWorkerType = worker.workerType ?? worker.trade;
      if (!workPackage.primaryWorkerType) {
        if (
          !issues.some(
            (issue) =>
              issue.code === "missing-primary-worker-type" &&
              issue.packageId === workPackage.id,
          )
        ) {
          issues.push({
            code: "missing-primary-worker-type",
            packageId: workPackage.id,
          });
        }
        continue;
      }
      if (actualWorkerType !== workPackage.primaryWorkerType) {
        issues.push({
          code: "worker-type-mismatch",
          packageId: workPackage.id,
          workerId: assignment.workerId,
          workDate: assignment.workDate,
          expectedWorkerType: workPackage.primaryWorkerType,
          ...(actualWorkerType ? { actualWorkerType } : {}),
        });
        continue;
      }

      scheduledHours += assignment.plannedHours;
      assignmentCount += 1;
    }

    const remainingHours = workPackage.targetHours - scheduledHours;
    if (
      remainingHours >
      getHoursTolerance(
        workPackage.targetHours,
        scheduledHours,
        assignmentCount,
      )
    ) {
      issues.push({
        code: "package-under-scheduled",
        packageId: workPackage.id,
        targetHours: workPackage.targetHours,
        scheduledHours,
        remainingHours,
      });
    }
  }

  for (const dailyPlan of dailyHoursByWorker.values()) {
    if (
      dailyPlan.scheduledHours - maxDailyHoursPerWorker >
      getHoursTolerance(
        dailyPlan.scheduledHours,
        maxDailyHoursPerWorker,
        dailyPlan.assignmentCount,
      )
    ) {
      issues.push({
        code: "daily-capacity-exceeded",
        workerId: dailyPlan.workerId,
        workDate: dailyPlan.workDate,
        scheduledHours: dailyPlan.scheduledHours,
        maxDailyHoursPerWorker,
        packageIds: [...dailyPlan.packageIds],
      });
    }
  }

  return issues;
}

export function getDailyCapacityIssueForScheduleAddition({
  workPackages,
  workers,
  assignedWorkerIds,
  maxDailyHoursPerWorker,
  packageId,
  assignment,
}: {
  workPackages: readonly WorkPackageLaborPlan[];
  workers: readonly WorkPackagePlanWorker[];
  assignedWorkerIds: readonly string[];
  maxDailyHoursPerWorker: number;
  packageId: string;
  assignment: WorkPackageLaborAssignment;
}): Extract<
  WorkPackageLaborPlanIssue,
  { code: "daily-capacity-exceeded" }
> | undefined {
  if (!workPackages.some((workPackage) => workPackage.id === packageId)) {
    throw new Error(
      "Cannot validate a schedule addition for an unknown work package.",
    );
  }

  const candidateWorkPackages = workPackages.map((workPackage) =>
    workPackage.id === packageId
      ? {
          ...workPackage,
          laborSchedule: [...(workPackage.laborSchedule ?? []), assignment],
        }
      : workPackage,
  );
  const capacityIssue = getWorkPackageLaborPlanIssues({
    workPackages: candidateWorkPackages,
    workers,
    assignedWorkerIds,
    maxDailyHoursPerWorker,
  }).find(
    (issue) =>
      issue.code === "daily-capacity-exceeded" &&
      issue.workerId === assignment.workerId &&
      issue.workDate === assignment.workDate,
  );

  return capacityIssue?.code === "daily-capacity-exceeded"
    ? capacityIssue
    : undefined;
}
