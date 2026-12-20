import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => navigation,
}));

import { WorkPackageScheduleManager } from "../src/components/admin/work-package-schedule-manager";
import type { AdminWorkPackage } from "../src/components/admin/work-package-manager";

describe("work package schedule manager", () => {
  const worker = {
    id: "worker_1",
    name: "Avery Worker",
    email: "avery@example.com",
    trade: "general_laborer" as const,
    workerType: "general_laborer" as const,
  };

  it("shows how many target labor hours remain unscheduled", () => {
    const markup = renderToStaticMarkup(
      <WorkPackageScheduleManager
        projectId="project_1"
        workPackages={[
          {
            id: "foundation",
            name: "Foundation",
            unit: "CY",
            plannedQuantity: 125,
            targetHours: 8,
            primaryWorkerType: "general_laborer",
            laborSchedule: [],
            activityWindowStart: "2026-03-01T00:00:00.000Z",
            activityWindowEnd: "2026-03-31T00:00:00.000Z",
            updatedAt: "2026-03-07T12:00:00.000Z",
          },
        ]}
        workers={[worker]}
        assignedWorkerIds={[worker.id]}
        maxDailyHoursPerWorker={8}
        onScheduleStateChange={vi.fn()}
      />,
    );

    expect(markup).toContain(
      "Foundation has 0.00 of 8.00 target labor hours scheduled. Schedule 8.00 more hours before review.",
    );
    expect(markup).toContain(
      "The activity window does not create worker assignments.",
    );
    expect(markup).toContain("Assigned worker");
    expect(markup).toContain("Work date");
    expect(markup).toContain("Planned hours");
    expect(markup).toContain('max="8"');
  });

  it("shows cross-package daily capacity conflicts for a worker", () => {
    const workPackages: AdminWorkPackage[] = [
      {
        id: "foundation",
        name: "Foundation",
        unit: "CY",
        plannedQuantity: 125,
        targetHours: 5,
        primaryWorkerType: "general_laborer",
        laborSchedule: [
          {
            workerId: worker.id,
            workDate: "2026-03-10",
            plannedHours: 5,
          },
        ],
        activityWindowStart: "2026-03-01T00:00:00.000Z",
        activityWindowEnd: "2026-03-31T00:00:00.000Z",
        updatedAt: "2026-03-07T12:00:00.000Z",
      },
      {
        id: "drywall",
        name: "Drywall",
        unit: "SF",
        plannedQuantity: 2000,
        targetHours: 5,
        primaryWorkerType: "general_laborer",
        laborSchedule: [
          {
            workerId: worker.id,
            workDate: "2026-03-10",
            plannedHours: 5,
          },
        ],
        activityWindowStart: "2026-03-01T00:00:00.000Z",
        activityWindowEnd: "2026-03-31T00:00:00.000Z",
        updatedAt: "2026-03-07T12:00:00.000Z",
      },
    ];
    const markup = renderToStaticMarkup(
      <WorkPackageScheduleManager
        projectId="project_1"
        workPackages={workPackages}
        workers={[worker]}
        assignedWorkerIds={[worker.id]}
        maxDailyHoursPerWorker={8}
        onScheduleStateChange={vi.fn()}
      />,
    );

    expect(markup).toContain(
      "Avery Worker has 10.00 planned hours on 2026-03-10 across Foundation and Drywall; the daily limit is 8.00.",
    );
    expect(markup).toContain("Reduce hours or move an assignment.");
  });

  it("shows fractional package-hour gaps with enough precision to resolve them", () => {
    const markup = renderToStaticMarkup(
      <WorkPackageScheduleManager
        projectId="project_1"
        workPackages={[
          {
            id: "foundation",
            name: "Foundation",
            unit: "CY",
            plannedQuantity: 125,
            targetHours: 8.004,
            primaryWorkerType: "general_laborer",
            laborSchedule: [
              {
                workerId: worker.id,
                workDate: "2026-03-10",
                plannedHours: 8,
              },
            ],
            activityWindowStart: "2026-03-01T00:00:00.000Z",
            activityWindowEnd: "2026-03-31T00:00:00.000Z",
            updatedAt: "2026-03-07T12:00:00.000Z",
          },
        ]}
        workers={[worker]}
        assignedWorkerIds={[worker.id]}
        maxDailyHoursPerWorker={8}
        onScheduleStateChange={vi.fn()}
      />,
    );

    expect(markup).toContain(
      "Foundation has 8.00 of 8.004 target labor hours scheduled. Schedule 0.004 more hours before review.",
    );
  });
});
