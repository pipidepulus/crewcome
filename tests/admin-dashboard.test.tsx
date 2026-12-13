import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  AdminDashboard,
  type AdminDashboardReport,
} from "../src/components/admin/admin-dashboard";

const report: AdminDashboardReport = {
  isDemoSeed: true,
  project: {
    id: "project_1",
    name: "Warehouse",
    code: "WH-01",
    status: "active",
    timeZone: "America/Chicago",
  },
  dateRanges: {
    current: { startDate: "2026-12-06", endDate: "2026-12-12" },
    previous: { startDate: "2026-11-29", endDate: "2026-12-05" },
  },
  costs: {
    planned: { status: "available", totalCostUsd: 12000 },
    actual: {
      status: "unavailable",
      reason: "missing_shift_attribution",
      uncostedApprovedHoursMs: 3600000,
    },
    currentPeriod: { status: "available", totalCostUsd: 450 },
    previousPeriod: { status: "available", totalCostUsd: 400 },
    trend: { status: "available", deltaUsd: 50, changePercent: 12.5 },
  },
  laborHours: {
    approved: 125.5,
    currentPeriod: 12,
    previousPeriod: 10,
    trend: { status: "available", deltaHours: 2 },
  },
};

describe("admin executive dashboard", () => {
  it("shows portfolio metrics, project filters, and honest unavailable costs", () => {
    const markup = renderToStaticMarkup(
      <AdminDashboard reports={[report]} />,
    );

    expect(markup).toContain("Active projects");
    expect(markup).toContain("Approved labor hours");
    expect(markup).toContain("125.50");
    expect(markup).toContain("Actual labor cost");
    expect(markup).toContain("Historical shift rates unavailable");
    expect(markup).toContain("Planned vs. actual cost");
    expect(markup).toContain("Project portfolio");
    expect(markup).toContain("Warehouse");
    expect(markup).toContain("WH-01");
    expect(markup).toContain("Demo");
    expect(markup).toContain('aria-label="Search projects"');
    expect(markup).toContain('aria-label="Filter projects by status"');
  });

  it("provides a project setup action when the company has no projects", () => {
    const markup = renderToStaticMarkup(<AdminDashboard reports={[]} />);

    expect(markup).toContain("No projects have been set up yet.");
    expect(markup).toContain("Create project");
    expect(markup).toContain('href="/admin/projects/new"');
  });
});
