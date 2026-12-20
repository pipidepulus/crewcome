import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => navigation,
}));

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

describe("admin project portfolio", () => {
  it("shows the project list without the executive metrics and cost chart", () => {
    const markup = renderToStaticMarkup(
      <AdminDashboard reports={[report]} />,
    );

    expect(markup).toContain("Project portfolio");
    expect(markup).toContain("Status");
    expect(markup).toContain("Approved LH");
    expect(markup).toContain("Planned cost");
    expect(markup).toContain("Actual cost");
    expect(markup).toContain("7-day cost change");
    expect(markup).toContain("125.50");
    expect(markup).toContain("Historical shift rates unavailable");
    expect(markup).toContain("Warehouse");
    expect(markup).toContain("WH-01");
    expect(markup).toContain("Demo");
    expect(markup).toContain('href="/admin/projects/project_1"');
    expect(markup).toContain('aria-label="Search projects"');
    expect(markup).toContain('aria-label="Filter projects by status"');
    expect(markup).not.toContain("Executive overview");
    expect(markup).not.toContain("Company performance metrics");
    expect(markup).not.toContain("Planned vs. actual cost");
    expect(markup).not.toContain("Active projects");
    expect(markup).not.toContain("Actual labor cost");
  });

  it("provides a project setup action when the company has no projects", () => {
    const markup = renderToStaticMarkup(<AdminDashboard reports={[]} />);

    expect(markup).toContain("No projects have been set up yet.");
    expect(markup).toContain("Create project");
    expect(markup).toContain('href="/admin/projects/new"');
  });

  it("offers archive and restore actions, including a status choice for legacy archives", () => {
    const legacyArchivedReport: AdminDashboardReport = {
      ...report,
      isDemoSeed: false,
      project: {
        ...report.project,
        id: "project_legacy",
        name: "Legacy project",
        status: "archived",
      },
    };
    const markup = renderToStaticMarkup(
      <AdminDashboard reports={[report, legacyArchivedReport]} />,
    );

    expect(markup).toContain('aria-label="Archive Warehouse"');
    expect(markup).toContain('aria-label="Restore Legacy project"');
    expect(markup).toContain(
      'aria-label="Restore Legacy project to status"',
    );
    expect(markup).toContain("Choose status");
    expect(markup).toContain('value="planning"');
    expect(markup).toContain('value="active"');
    expect(markup).toContain('value="completed"');
  });
});
