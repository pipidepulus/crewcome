import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("../src/components/admin/project-site-map", () => ({
  ProjectSiteMap: () => (
    <div role="region" aria-label="Project site map" />
  ),
}));

import { AdminProjectWorkspace } from "../src/components/admin/admin-project-workspace";

describe("admin project execution workspace", () => {
  it("shows scoped project costs, native package units, attendance, and GPS flags", () => {
    const markup = renderToStaticMarkup(
      <AdminProjectWorkspace
        project={{
          id: "project_1",
          name: "Warehouse",
          code: "WH-01",
          status: "active",
          isDemoSeed: true,
          usZipCode: "60601",
          usStateCode: "IL",
          timeZone: "America/Chicago",
          supervisorId: "supervisor_1",
          assignedWorkerIds: ["worker_1"],
          geofence: {
            type: "Polygon",
            coordinates: [
              [
                [-87.63, 41.88],
                [-87.62, 41.88],
                [-87.62, 41.89],
                [-87.63, 41.88],
              ],
            ],
          },
        }}
        report={{
          project: {
            id: "project_1",
            name: "Warehouse",
            code: "WH-01",
            status: "active",
            timeZone: "America/Chicago",
          },
          dateRanges: {
            current: { startDate: "2026-03-01", endDate: "2026-03-07" },
            previous: { startDate: "2026-02-22", endDate: "2026-02-28" },
          },
          costs: {
            planned: { status: "available", totalCostUsd: 1200 },
            actual: {
              status: "unavailable",
              reason: "missing_shift_attribution",
              uncostedApprovedHoursMs: 3600000,
            },
            currentPeriod: { status: "available", totalCostUsd: 0 },
            previousPeriod: { status: "available", totalCostUsd: 0 },
            trend: { status: "available", deltaUsd: 0, changePercent: null },
          },
          laborHours: {
            approved: 1,
            currentPeriod: 0,
            previousPeriod: 0,
            trend: { status: "available", deltaHours: 0 },
          },
        }}
        workPackages={[
          {
            id: "package_1",
            name: "Foundation",
            unit: "CY",
            plannedQuantity: 125,
            targetHours: 40,
            primaryWorkerType: "general_laborer",
            plannedCost: { status: "available", totalCostUsd: 960 },
            actualCost: { status: "unavailable", reason: "needs_review" },
          },
        ]}
        attendance={[
          {
            id: "attendance_1",
            workerId: "worker_1",
            isSupervisor: false,
            workDate: "2026-03-07",
            approvedHours: 3600000,
            allocatedHours: 2700000,
            unallocatedHours: 900000,
            allocatedPackageHours: [
              { workPackageId: "package_1", durationMs: 2700000 },
            ],
            updatedAt: "2026-03-08T12:00:00.000Z",
            shiftCost: { status: "available", totalCostUsd: 24 },
            currentConsolidation: {
              status: "needs_review",
              packageCosts: [{ workPackageId: "package_1", costUsd: 18 }],
              unallocatedCostUsd: 6,
            },
            gpsFlags: [
              {
                lowAccuracy: true,
                outsidePerimeter: false,
                accuracyMeters: 80,
              },
            ],
          },
        ]}
        gpsPins={[
          {
            id: "pin_1",
            longitude: -87.625,
            latitude: 41.885,
            status: "review",
          },
        ]}
      />,
    );

    expect(markup).toContain("Warehouse");
    expect(markup).toContain("Demo");
    expect(markup).toContain("$1,200.00");
    expect(markup).toContain("Historical shift rates unavailable");
    expect(markup).toContain("Work package productivity");
    expect(markup).toContain("125.00 CY");
    expect(markup).toContain("Production reporting is not available yet.");
    expect(markup).toContain("Unallocated LH");
    expect(markup).toContain("GPS review");
    expect(markup).toContain("Project site map");
  });
});
