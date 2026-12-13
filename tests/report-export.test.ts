import { describe, expect, it } from "vitest";
import {
  buildReportExportTable,
  serializeReportExportCsv,
} from "../src/services/report-export";

const project = {
  id: "project_1",
  name: "Warehouse",
  code: "WH-01",
};

const workPackage = {
  id: "package_1",
  projectId: "project_1",
  name: "Foundation",
  unit: "CY" as const,
  plannedQuantity: 125,
  targetHours: 40,
  activityWindowStart: new Date("2026-03-01T00:00:00.000Z"),
  activityWindowEnd: new Date("2026-03-31T00:00:00.000Z"),
};

const inRangeAttendance = {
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
      workerType: "general_laborer" as const,
      rateUsd: 24,
      rateEffectiveAt: new Date("2026-03-01T00:00:00.000Z"),
      shiftStartedAt: new Date("2026-03-02T08:00:00.000Z"),
    },
  ],
  laborCostConsolidation: {
    status: "confirmed" as const,
    current: {
      packageCosts: [{ workPackageId: "package_1", costUsd: 36 }],
      unallocatedCostUsd: 12,
    },
  },
};

const dateRange = { startDate: "2026-03-01", endDate: "2026-03-03" };

describe("report export tables", () => {
  it("builds date-scoped attendance, shift-cost, and native-unit productivity rows", () => {
    const tableInput = {
      projects: [project],
      workPackages: [workPackage],
      attendanceRecords: [
        inRangeAttendance,
        { ...inRangeAttendance, workDate: "2026-03-04" },
      ],
      dateRange,
    };

    expect(
      buildReportExportTable({
        ...tableInput,
        reportType: "attendance_summary",
      }).rows,
    ).toEqual([
      {
        projectCode: "WH-01",
        projectName: "Warehouse",
        workDate: "2026-03-02",
        workerId: "worker_1",
        approvedLaborHours: 2,
        allocatedLaborHours: 1.5,
        unallocatedLaborHours: 0.5,
        gpsFlagCount: 2,
      },
    ]);

    expect(
      buildReportExportTable({
        ...tableInput,
        reportType: "labor_cost_usd",
      }).rows,
    ).toEqual([
      {
        projectCode: "WH-01",
        projectName: "Warehouse",
        workDate: "2026-03-02",
        workerId: "worker_1",
        actualCostUsd: 48,
        costStatus: "available",
        consolidatedPackageCostUsd: 36,
        consolidatedUnallocatedCostUsd: 12,
      },
    ]);

    expect(
      buildReportExportTable({
        ...tableInput,
        reportType: "package_productivity",
      }).rows,
    ).toEqual([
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
  });

  it("neutralizes spreadsheet formulas when serializing CSV values", () => {
    const table = buildReportExportTable({
      reportType: "attendance_summary",
      dateRange,
      projects: [{ ...project, name: "=HYPERLINK(\"https://example.test\")" }],
      workPackages: [],
      attendanceRecords: [inRangeAttendance],
    });

    expect(serializeReportExportCsv(table)).toContain(
      "'=HYPERLINK(\"\"https://example.test\"\")",
    );
  });
});
