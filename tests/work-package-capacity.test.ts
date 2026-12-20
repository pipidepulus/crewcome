import { describe, expect, it } from "vitest";
import {
  getDailyCapacityIssueForScheduleAddition,
  getWorkPackageLaborPlanIssues,
} from "../src/lib/work-package-capacity";

const assignedWorkers = [
  {
    id: "worker_1",
    trade: "general_laborer" as const,
  },
  {
    id: "worker_2",
    trade: "concrete_finisher" as const,
  },
];

const assignedWorkerIds = ["worker_1"];

describe("work-package labor plan validation", () => {
  it("reports package hours that remain unscheduled", () => {
    const issues = getWorkPackageLaborPlanIssues({
      workPackages: [
        {
          id: "package_1",
          name: "Foundation",
          targetHours: 8,
          primaryWorkerType: "general_laborer",
          laborSchedule: [
            {
              workerId: "worker_1",
              workDate: "2026-03-01",
              plannedHours: 6,
            },
          ],
        },
      ],
      workers: assignedWorkers,
      assignedWorkerIds,
      maxDailyHoursPerWorker: 8,
    });

    expect(issues).toContainEqual({
      code: "package-under-scheduled",
      packageId: "package_1",
      targetHours: 8,
      scheduledHours: 6,
      remainingHours: 2,
    });
  });

  it("rejects workers who are not assigned to the project or package trade", () => {
    const issues = getWorkPackageLaborPlanIssues({
      workPackages: [
        {
          id: "package_1",
          name: "Foundation",
          targetHours: 4,
          primaryWorkerType: "general_laborer",
          laborSchedule: [
            {
              workerId: "worker_2",
              workDate: "2026-03-01",
              plannedHours: 2,
            },
            {
              workerId: "worker_missing",
              workDate: "2026-03-01",
              plannedHours: 2,
            },
          ],
        },
      ],
      workers: assignedWorkers,
      assignedWorkerIds,
      maxDailyHoursPerWorker: 8,
    });

    expect(issues).toContainEqual({
      code: "worker-not-assigned",
      packageId: "package_1",
      workerId: "worker_2",
      workDate: "2026-03-01",
    });
    expect(issues).toContainEqual({
      code: "worker-not-found",
      packageId: "package_1",
      workerId: "worker_missing",
      workDate: "2026-03-01",
    });
    expect(issues).not.toContainEqual(
      expect.objectContaining({ code: "worker-type-mismatch" }),
    );
  });

  it("rejects an assigned worker whose type does not match the package", () => {
    const issues = getWorkPackageLaborPlanIssues({
      workPackages: [
        {
          id: "package_1",
          name: "Foundation",
          targetHours: 4,
          primaryWorkerType: "general_laborer",
          laborSchedule: [
            {
              workerId: "worker_2",
              workDate: "2026-03-01",
              plannedHours: 4,
            },
          ],
        },
      ],
      workers: assignedWorkers,
      assignedWorkerIds: ["worker_2"],
      maxDailyHoursPerWorker: 8,
    });

    expect(issues).toContainEqual({
      code: "worker-type-mismatch",
      packageId: "package_1",
      workerId: "worker_2",
      workDate: "2026-03-01",
      expectedWorkerType: "general_laborer",
      actualWorkerType: "concrete_finisher",
    });
  });

  it("aggregates a worker's planned hours across packages on the same date", () => {
    const issues = getWorkPackageLaborPlanIssues({
      workPackages: [
        {
          id: "package_1",
          name: "Foundation",
          targetHours: 5,
          primaryWorkerType: "general_laborer",
          laborSchedule: [
            {
              workerId: "worker_1",
              workDate: "2026-03-01",
              plannedHours: 5,
            },
          ],
        },
        {
          id: "package_2",
          name: "Site cleanup",
          targetHours: 4,
          primaryWorkerType: "general_laborer",
          laborSchedule: [
            {
              workerId: "worker_1",
              workDate: "2026-03-01",
              plannedHours: 4,
            },
          ],
        },
      ],
      workers: assignedWorkers,
      assignedWorkerIds,
      maxDailyHoursPerWorker: 8,
    });

    expect(issues).toContainEqual({
      code: "daily-capacity-exceeded",
      workerId: "worker_1",
      workDate: "2026-03-01",
      scheduledHours: 9,
      maxDailyHoursPerWorker: 8,
      packageIds: ["package_1", "package_2"],
    });
  });

  it("rejects adding a second 8-hour package assignment for the same worker and date", () => {
    const issue = getDailyCapacityIssueForScheduleAddition({
      workPackages: [
        {
          id: "site-pre-test",
          name: "Site Pre Test",
          targetHours: 40,
          primaryWorkerType: "general_laborer",
          laborSchedule: [
            {
              workerId: "worker_1",
              workDate: "2026-12-20",
              plannedHours: 8,
            },
          ],
        },
        {
          id: "paint",
          name: "Paint",
          targetHours: 40,
          primaryWorkerType: "general_laborer",
          laborSchedule: [],
        },
      ],
      packageId: "paint",
      assignment: {
        workerId: "worker_1",
        workDate: "2026-12-20",
        plannedHours: 8,
      },
      workers: assignedWorkers,
      assignedWorkerIds,
      maxDailyHoursPerWorker: 8,
    });

    expect(issue).toEqual({
      code: "daily-capacity-exceeded",
      workerId: "worker_1",
      workDate: "2026-12-20",
      scheduledHours: 16,
      maxDailyHoursPerWorker: 8,
      packageIds: ["site-pre-test", "paint"],
    });
  });

  it("reports fractional daily overages instead of rounding them away", () => {
    const issues = getWorkPackageLaborPlanIssues({
      workPackages: [
        {
          id: "package_1",
          name: "Foundation",
          targetHours: 4.004,
          primaryWorkerType: "general_laborer",
          laborSchedule: [
            {
              workerId: "worker_1",
              workDate: "2026-03-10",
              plannedHours: 4.004,
            },
          ],
        },
        {
          id: "package_2",
          name: "Drywall",
          targetHours: 4.004,
          primaryWorkerType: "general_laborer",
          laborSchedule: [
            {
              workerId: "worker_1",
              workDate: "2026-03-10",
              plannedHours: 4.004,
            },
          ],
        },
      ],
      workers: assignedWorkers,
      assignedWorkerIds,
      maxDailyHoursPerWorker: 8,
    });

    expect(issues).toContainEqual(
      expect.objectContaining({
        code: "daily-capacity-exceeded",
        workerId: "worker_1",
        workDate: "2026-03-10",
      }),
    );
  });

  it("rejects a daily overage smaller than one hundredth of an hour", () => {
    const issues = getWorkPackageLaborPlanIssues({
      workPackages: [
        {
          id: "package_1",
          name: "Foundation",
          targetHours: 8.001,
          primaryWorkerType: "general_laborer",
          laborSchedule: [
            {
              workerId: "worker_1",
              workDate: "2026-03-10",
              plannedHours: 8.001,
            },
          ],
        },
      ],
      workers: assignedWorkers,
      assignedWorkerIds,
      maxDailyHoursPerWorker: 8,
    });

    expect(issues).toContainEqual({
      code: "daily-capacity-exceeded",
      workerId: "worker_1",
      workDate: "2026-03-10",
      scheduledHours: 8.001,
      maxDailyHoursPerWorker: 8,
      packageIds: ["package_1"],
    });
  });

  it("reports fractional package-hour gaps without treating floating-point noise as a gap", () => {
    const underScheduledIssues = getWorkPackageLaborPlanIssues({
      workPackages: [
        {
          id: "package_1",
          name: "Foundation",
          targetHours: 4.004,
          primaryWorkerType: "general_laborer",
          laborSchedule: [
            {
              workerId: "worker_1",
              workDate: "2026-03-10",
              plannedHours: 4,
            },
          ],
        },
      ],
      workers: assignedWorkers,
      assignedWorkerIds,
      maxDailyHoursPerWorker: 8,
    });

    expect(underScheduledIssues).toContainEqual(
      expect.objectContaining({
        code: "package-under-scheduled",
        packageId: "package_1",
        remainingHours: expect.closeTo(0.004, 10),
      }),
    );

    const boundaryIssues = getWorkPackageLaborPlanIssues({
      workPackages: [
        {
          id: "package_1",
          name: "Foundation",
          targetHours: 0.3,
          primaryWorkerType: "general_laborer",
          laborSchedule: [
            {
              workerId: "worker_1",
              workDate: "2026-03-10",
              plannedHours: 0.1,
            },
            {
              workerId: "worker_1",
              workDate: "2026-03-10",
              plannedHours: 0.2,
            },
          ],
        },
      ],
      workers: assignedWorkers,
      assignedWorkerIds,
      maxDailyHoursPerWorker: 0.3,
    });

    expect(boundaryIssues).toEqual([]);
  });
});
