import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connectToDatabase: vi.fn(),
  requireCompanyRole: vi.fn(),
  projectFind: vi.fn(),
  projectSelect: vi.fn(),
  projectLean: vi.fn(),
  workPackageFind: vi.fn(),
  workPackageSelect: vi.fn(),
  workPackageLean: vi.fn(),
  attendanceFind: vi.fn(),
  attendanceSelect: vi.fn(),
  attendanceLean: vi.fn(),
  reportExportLogCreate: vi.fn(),
}));

vi.mock("../src/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/auth")>();
  return {
    ...actual,
    requireCompanyRole: mocks.requireCompanyRole,
  };
});

vi.mock("../src/lib/connect-mongodb", () => ({
  default: mocks.connectToDatabase,
}));

vi.mock("../src/lib/models/project", () => ({
  Project: {
    find: mocks.projectFind,
  },
}));

vi.mock("../src/lib/models/work-package", () => ({
  WorkPackage: {
    find: mocks.workPackageFind,
  },
}));

vi.mock("../src/lib/models/attendance-record", () => ({
  AttendanceRecord: {
    find: mocks.attendanceFind,
  },
}));

vi.mock("../src/lib/models/report-export-log", () => ({
  ReportExportLog: {
    create: mocks.reportExportLogCreate,
  },
}));

import { AuthorizationError } from "../src/lib/auth";
import { GET } from "../src/app/api/admin/exports/route";

const principal = {
  userId: "clerk_admin_1",
  companyId: "company_1",
  role: "admin" as const,
};

function callExport(query: string) {
  return GET(new Request(`http://localhost/api/admin/exports?${query}`));
}

describe("admin report export route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireCompanyRole.mockResolvedValue(principal);
    mocks.connectToDatabase.mockResolvedValue(undefined);
    mocks.projectFind.mockReturnValue({ select: mocks.projectSelect });
    mocks.projectSelect.mockReturnValue({ lean: mocks.projectLean });
    mocks.projectLean.mockResolvedValue([
      {
        _id: "project_1",
        name: "Warehouse",
        code: "WH-01",
      },
    ]);
    mocks.workPackageFind.mockReturnValue({
      select: mocks.workPackageSelect,
    });
    mocks.workPackageSelect.mockReturnValue({ lean: mocks.workPackageLean });
    mocks.workPackageLean.mockResolvedValue([
      {
        _id: "package_1",
        projectId: "project_1",
        name: "Foundation",
        unit: "CY",
        plannedQuantity: 125,
        targetHours: 40,
        activityWindowStart: new Date("2026-03-01T00:00:00.000Z"),
        activityWindowEnd: new Date("2026-03-31T00:00:00.000Z"),
      },
    ]);
    mocks.attendanceFind.mockReturnValue({
      select: mocks.attendanceSelect,
    });
    mocks.attendanceSelect.mockReturnValue({ lean: mocks.attendanceLean });
    mocks.attendanceLean.mockResolvedValue([
      {
        projectId: "project_1",
        workerId: "worker_1",
        workDate: "2026-03-02",
        approvedHours: 7_200_000,
        allocatedPackageHours: [
          { workPackageId: "package_1", durationMs: 5_400_000 },
        ],
        unallocatedHours: 1_800_000,
        gpsFlags: [
          { lowAccuracy: true, outsidePerimeter: false },
          { lowAccuracy: false, outsidePerimeter: true },
        ],
        shiftLaborAttributions: [
          {
            shiftId: "shift_1",
            approvedHoursMs: 7_200_000,
            workerType: "general_laborer",
            rateUsd: 24,
            rateEffectiveAt: new Date("2026-03-01T00:00:00.000Z"),
            shiftStartedAt: new Date("2026-03-02T08:00:00.000Z"),
          },
        ],
        laborCostConsolidation: {
          status: "confirmed",
          current: {
            totalCostUsd: 48,
            packageCosts: [{ workPackageId: "package_1", costUsd: 36 }],
            unallocatedCostUsd: 12,
          },
        },
      },
    ]);
    mocks.reportExportLogCreate.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("scopes data to the admin's company and logs a CSV download", async () => {
    const response = await callExport(
      "reportType=attendance_summary&startDate=2026-03-01&endDate=2026-03-03&projectId=project_1&format=csv",
    );
    const csv = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/csv");
    expect(response.headers.get("content-disposition")).toContain(
      "attendance_summary-2026-03-01-to-2026-03-03.csv",
    );
    expect(mocks.requireCompanyRole).toHaveBeenCalledWith(["admin"]);
    expect(mocks.projectFind).toHaveBeenCalledWith({
      companyId: "company_1",
      _id: { $in: ["project_1"] },
    });
    expect(mocks.workPackageFind).toHaveBeenCalledWith({
      projectId: { $in: ["project_1"] },
    });
    expect(mocks.attendanceFind).toHaveBeenCalledWith({
      projectId: { $in: ["project_1"] },
      workDate: { $gte: "2026-03-01", $lte: "2026-03-03" },
    });
    expect(mocks.reportExportLogCreate).toHaveBeenCalledWith({
      companyId: "company_1",
      exportedByAdminId: "clerk_admin_1",
      projectIds: ["project_1"],
      reportType: "attendance_summary",
      format: "csv",
      dateRange: { startDate: "2026-03-01", endDate: "2026-03-03" },
    });
    expect(csv).toContain("WH-01");
    expect(csv).toContain("2");
  });

  it("returns and logs a normalized JSON download", async () => {
    const response = await callExport(
      "reportType=package_productivity&startDate=2026-03-01&endDate=2026-03-03&format=json",
    );
    const table = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("content-disposition")).toContain(
      "package_productivity-2026-03-01-to-2026-03-03.json",
    );
    expect(table.rows).toEqual([
      {
        projectCode: "WH-01",
        projectName: "Warehouse",
        workPackageId: "package_1",
        workPackage: "Foundation",
        unit: "CY",
        activityStartDate: "2026-03-01",
        activityEndDate: "2026-03-31",
        plannedQuantity: 125,
        actualQuantity: null,
        targetLaborHours: 40,
        allocatedLaborHours: 1.5,
        productionStatus: "not_reported",
      },
    ]);
    expect(mocks.reportExportLogCreate).toHaveBeenCalledWith({
      companyId: "company_1",
      exportedByAdminId: "clerk_admin_1",
      projectIds: ["project_1"],
      reportType: "package_productivity",
      format: "json",
      dateRange: { startDate: "2026-03-01", endDate: "2026-03-03" },
    });
  });

  it("returns a preview without recording a download", async () => {
    const response = await callExport(
      "reportType=attendance_summary&startDate=2026-03-01&endDate=2026-03-03",
    );
    const table = await response.json();

    expect(response.status).toBe(200);
    expect(table.reportType).toBe("attendance_summary");
    expect(table.rows).toHaveLength(1);
    expect(response.headers.get("content-disposition")).toBeNull();
    expect(mocks.reportExportLogCreate).not.toHaveBeenCalled();
  });

  it("rejects invalid calendar dates before querying projects", async () => {
    const response = await callExport(
      "reportType=attendance_summary&startDate=2026-02-31&endDate=2026-03-03",
    );

    expect(response.status).toBe(400);
    expect(mocks.projectFind).not.toHaveBeenCalled();
    expect(mocks.attendanceFind).not.toHaveBeenCalled();
    expect(mocks.reportExportLogCreate).not.toHaveBeenCalled();
  });

  it("does not serve a download when the audit log cannot be saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.reportExportLogCreate.mockRejectedValue(
      new Error("Audit storage is unavailable."),
    );

    const response = await callExport(
      "reportType=attendance_summary&startDate=2026-03-01&endDate=2026-03-03&format=csv",
    );

    expect(response.status).toBe(500);
    expect(response.headers.get("content-disposition")).toBeNull();
    expect(await response.json()).toEqual({
      error: "Unable to prepare the report export.",
    });
    expect(mocks.reportExportLogCreate).toHaveBeenCalledTimes(1);
  });

  it("rejects projects outside the company before reading report data", async () => {
    mocks.projectLean.mockResolvedValue([]);

    const response = await callExport(
      "reportType=attendance_summary&startDate=2026-03-01&endDate=2026-03-03&projectId=other_company_project",
    );

    expect(response.status).toBe(400);
    expect(mocks.projectFind).toHaveBeenCalledWith({
      companyId: "company_1",
      _id: { $in: ["other_company_project"] },
    });
    expect(mocks.workPackageFind).not.toHaveBeenCalled();
    expect(mocks.attendanceFind).not.toHaveBeenCalled();
    expect(mocks.reportExportLogCreate).not.toHaveBeenCalled();
  });

  it("denies non-admins before querying project data", async () => {
    mocks.requireCompanyRole.mockRejectedValue(
      new AuthorizationError("FORBIDDEN", "Company role is not authorized"),
    );

    const response = await callExport(
      "reportType=attendance_summary&startDate=2026-03-01&endDate=2026-03-03",
    );

    expect(response.status).toBe(403);
    expect(mocks.connectToDatabase).not.toHaveBeenCalled();
    expect(mocks.projectFind).not.toHaveBeenCalled();
    expect(mocks.workPackageFind).not.toHaveBeenCalled();
    expect(mocks.attendanceFind).not.toHaveBeenCalled();
    expect(mocks.reportExportLogCreate).not.toHaveBeenCalled();
  });
});
