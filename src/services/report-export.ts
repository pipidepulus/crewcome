import type { WorkPackageUnit } from "../lib/models/work-package";
import {
  calculateActualLaborCostUsd,
  type ShiftLaborAttribution,
} from "./project-cost-report";

const millisecondsPerHour = 60 * 60 * 1000;

export const REPORT_EXPORT_TYPES = [
  "attendance_summary",
  "labor_cost_usd",
  "package_productivity",
] as const;

export type ReportExportType = (typeof REPORT_EXPORT_TYPES)[number];

export interface ReportExportDateRange {
  startDate: string;
  endDate: string;
}

export interface ReportExportColumn {
  key: string;
  label: string;
}

export type ReportExportCell = string | number | null;

export interface ReportExportTable {
  reportType: ReportExportType;
  dateRange: ReportExportDateRange;
  columns: ReportExportColumn[];
  rows: Record<string, ReportExportCell>[];
}

export interface ReportExportProject {
  id: string;
  name: string;
  code: string;
}

export interface ReportExportWorkPackage {
  id: string;
  projectId: string;
  name: string;
  unit: WorkPackageUnit;
  plannedQuantity: number;
  targetHours: number;
  activityWindowStart: Date;
  activityWindowEnd: Date;
}

export interface ReportExportAttendanceRecord {
  projectId: string;
  workerId: string;
  workDate: string;
  approvedHours: number;
  allocatedPackageHours?: Array<{
    workPackageId: string;
    durationMs: number;
  }>;
  unallocatedHours?: number;
  gpsFlags?: Array<{
    lowAccuracy: boolean;
    outsidePerimeter: boolean;
  }>;
  shiftLaborAttributions?: ShiftLaborAttribution[];
  laborCostConsolidation?: {
    status: "confirmed" | "needs_review";
    current?: {
      totalCostUsd?: number;
      packageCosts: Array<{ workPackageId: string; costUsd: number }>;
      unallocatedCostUsd: number;
    };
  };
}

export interface BuildReportExportTableInput {
  reportType: ReportExportType;
  dateRange: ReportExportDateRange;
  projects: readonly ReportExportProject[];
  workPackages: readonly ReportExportWorkPackage[];
  attendanceRecords: readonly ReportExportAttendanceRecord[];
}

const reportColumns: Record<ReportExportType, ReportExportColumn[]> = {
  attendance_summary: [
    { key: "projectCode", label: "Project code" },
    { key: "projectName", label: "Project name" },
    { key: "workDate", label: "Work date" },
    { key: "workerId", label: "Worker ID" },
    { key: "approvedLaborHours", label: "Approved labor hours" },
    { key: "allocatedLaborHours", label: "Allocated labor hours" },
    { key: "unallocatedLaborHours", label: "Unallocated labor hours" },
    { key: "gpsFlagCount", label: "GPS flag count" },
  ],
  labor_cost_usd: [
    { key: "projectCode", label: "Project code" },
    { key: "projectName", label: "Project name" },
    { key: "workDate", label: "Work date" },
    { key: "workerId", label: "Worker ID" },
    { key: "actualCostUsd", label: "Actual labor cost (USD)" },
    { key: "costStatus", label: "Cost status" },
    { key: "consolidatedPackageCostUsd", label: "Consolidated package cost (USD)" },
    {
      key: "consolidatedUnallocatedCostUsd",
      label: "Consolidated unallocated cost (USD)",
    },
  ],
  package_productivity: [
    { key: "projectCode", label: "Project code" },
    { key: "projectName", label: "Project name" },
    { key: "workPackageId", label: "Work package ID" },
    { key: "workPackage", label: "Work package" },
    { key: "unit", label: "Unit" },
    { key: "activityStartDate", label: "Activity start date" },
    { key: "activityEndDate", label: "Activity end date" },
    { key: "plannedQuantity", label: "Planned quantity" },
    { key: "actualQuantity", label: "Actual quantity" },
    { key: "targetLaborHours", label: "Target labor hours" },
    { key: "allocatedLaborHours", label: "Allocated labor hours" },
    { key: "productionStatus", label: "Production status" },
  ],
};

export function isValidReportDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

export function buildReportExportTable({
  reportType,
  dateRange,
  projects,
  workPackages,
  attendanceRecords,
}: BuildReportExportTableInput): ReportExportTable {
  assertDateRange(dateRange);

  const projectsById = new Map(projects.map((project) => [project.id, project]));
  const records = attendanceRecords.filter((record) => {
    assertValidDate(record.workDate, "Attendance work date");
    return (
      record.workDate >= dateRange.startDate &&
      record.workDate <= dateRange.endDate
    );
  });

  const rows =
    reportType === "attendance_summary"
      ? buildAttendanceRows(records, projectsById)
      : reportType === "labor_cost_usd"
        ? buildLaborCostRows(records, projectsById)
        : buildPackageProductivityRows(
            records,
            workPackages,
            projectsById,
            dateRange,
          );

  return {
    reportType,
    dateRange: { ...dateRange },
    columns: reportColumns[reportType],
    rows,
  };
}

export function serializeReportExportCsv(table: ReportExportTable): string {
  const header = table.columns.map(({ label }) => serializeCsvCell(label));
  const rows = table.rows.map((row) =>
    table.columns.map(({ key }) => serializeCsvCell(row[key] ?? "")).join(","),
  );

  return `${[header.join(","), ...rows].join("\r\n")}\r\n`;
}

export function serializeReportExportJson(table: ReportExportTable): string {
  return `${JSON.stringify(table, null, 2)}\n`;
}

function buildAttendanceRows(
  records: readonly ReportExportAttendanceRecord[],
  projectsById: ReadonlyMap<string, ReportExportProject>,
): Record<string, ReportExportCell>[] {
  return sortAttendanceRecords(records, projectsById).map((record) => {
    const project = getProject(record.projectId, projectsById);
    const allocatedHoursMs = sumAllocatedPackageHours(record);
    const unallocatedHoursMs = assertFiniteNonNegative(
      record.unallocatedHours ?? 0,
      "Unallocated hours",
    );

    return {
      projectCode: project.code,
      projectName: project.name,
      workDate: record.workDate,
      workerId: record.workerId,
      approvedLaborHours: toHours(record.approvedHours, "Approved hours"),
      allocatedLaborHours: toHours(allocatedHoursMs, "Allocated hours"),
      unallocatedLaborHours: toHours(unallocatedHoursMs, "Unallocated hours"),
      gpsFlagCount:
        record.gpsFlags?.filter(
          ({ lowAccuracy, outsidePerimeter }) =>
            lowAccuracy || outsidePerimeter,
        ).length ?? 0,
    };
  });
}

function buildLaborCostRows(
  records: readonly ReportExportAttendanceRecord[],
  projectsById: ReadonlyMap<string, ReportExportProject>,
): Record<string, ReportExportCell>[] {
  return sortAttendanceRecords(records, projectsById).map((record) => {
    const project = getProject(record.projectId, projectsById);
    const actualCost = calculateActualLaborCostUsd([
      {
        approvedHoursMs: record.approvedHours,
        shiftLaborAttributions: record.shiftLaborAttributions,
      },
    ]);
    const consolidation = getConfirmedConsolidation(record);

    return {
      projectCode: project.code,
      projectName: project.name,
      workDate: record.workDate,
      workerId: record.workerId,
      actualCostUsd:
        actualCost.status === "available" ? actualCost.totalCostUsd : null,
      costStatus: actualCost.status,
      consolidatedPackageCostUsd: consolidation
        ? sumUsd(consolidation.packageCosts.map(({ costUsd }) => costUsd))
        : null,
      consolidatedUnallocatedCostUsd: consolidation
        ? roundUsd(consolidation.unallocatedCostUsd)
        : null,
    };
  });
}

function buildPackageProductivityRows(
  records: readonly ReportExportAttendanceRecord[],
  workPackages: readonly ReportExportWorkPackage[],
  projectsById: ReadonlyMap<string, ReportExportProject>,
  dateRange: ReportExportDateRange,
): Record<string, ReportExportCell>[] {
  const packagesByKey = new Map<string, ReportExportWorkPackage>();
  const allocatedHoursByPackage = new Map<string, number>();

  for (const workPackage of workPackages) {
    getProject(workPackage.projectId, projectsById);
    const key = packageKey(workPackage.projectId, workPackage.id);
    if (packagesByKey.has(key)) {
      throw new RangeError("Report data contains a duplicate work package.");
    }
    packagesByKey.set(key, workPackage);
  }

  for (const record of records) {
    getProject(record.projectId, projectsById);
    for (const allocation of record.allocatedPackageHours ?? []) {
      const key = packageKey(record.projectId, allocation.workPackageId);
      if (!packagesByKey.has(key)) {
        throw new RangeError(
          "Attendance allocation references an unavailable work package.",
        );
      }

      const durationMs = assertFiniteNonNegative(
        allocation.durationMs,
        "Allocated package hours",
      );
      allocatedHoursByPackage.set(
        key,
        (allocatedHoursByPackage.get(key) ?? 0) + durationMs,
      );
    }
  }

  return [...workPackages]
    .filter((workPackage) => {
      const key = packageKey(workPackage.projectId, workPackage.id);
      const activityStartDate = dateAsIsoDate(
        workPackage.activityWindowStart,
        "Work package activity start",
      );
      const activityEndDate = dateAsIsoDate(
        workPackage.activityWindowEnd,
        "Work package activity end",
      );
      if (activityStartDate > activityEndDate) {
        throw new RangeError("Work package activity dates are invalid.");
      }

      return (
        (activityStartDate <= dateRange.endDate &&
          activityEndDate >= dateRange.startDate) ||
        (allocatedHoursByPackage.get(key) ?? 0) > 0
      );
    })
    .sort((left, right) => {
      const leftProject = getProject(left.projectId, projectsById);
      const rightProject = getProject(right.projectId, projectsById);
      return (
        compareText(leftProject.code, rightProject.code) ||
        compareText(left.name, right.name) ||
        compareText(left.id, right.id)
      );
    })
    .map((workPackage) => {
      const project = getProject(workPackage.projectId, projectsById);
      const activityStartDate = dateAsIsoDate(
        workPackage.activityWindowStart,
        "Work package activity start",
      );
      const activityEndDate = dateAsIsoDate(
        workPackage.activityWindowEnd,
        "Work package activity end",
      );

      return {
        projectCode: project.code,
        projectName: project.name,
        workPackageId: workPackage.id,
        workPackage: workPackage.name,
        unit: workPackage.unit,
        activityStartDate,
        activityEndDate,
        plannedQuantity: assertFiniteNonNegative(
          workPackage.plannedQuantity,
          "Planned quantity",
        ),
        actualQuantity: null,
        targetLaborHours: assertFiniteNonNegative(
          workPackage.targetHours,
          "Target labor hours",
        ),
        allocatedLaborHours: toHours(
          allocatedHoursByPackage.get(
            packageKey(workPackage.projectId, workPackage.id),
          ) ?? 0,
          "Allocated hours",
        ),
        productionStatus: "not_reported",
      };
    });
}

function sortAttendanceRecords(
  records: readonly ReportExportAttendanceRecord[],
  projectsById: ReadonlyMap<string, ReportExportProject>,
): ReportExportAttendanceRecord[] {
  return [...records].sort((left, right) => {
    const leftProject = getProject(left.projectId, projectsById);
    const rightProject = getProject(right.projectId, projectsById);
    return (
      compareText(leftProject.code, rightProject.code) ||
      compareText(left.workDate, right.workDate) ||
      compareText(left.workerId, right.workerId)
    );
  });
}

function getConfirmedConsolidation(
  record: ReportExportAttendanceRecord,
): NonNullable<ReportExportAttendanceRecord["laborCostConsolidation"]>["current"] | null {
  const consolidation = record.laborCostConsolidation;
  if (consolidation?.status !== "confirmed") {
    return null;
  }
  if (!consolidation.current) {
    throw new RangeError("Confirmed labor-cost consolidation is incomplete.");
  }
  return consolidation.current;
}

function sumAllocatedPackageHours(
  record: ReportExportAttendanceRecord,
): number {
  return (record.allocatedPackageHours ?? []).reduce(
    (total, allocation) =>
      total +
      assertFiniteNonNegative(allocation.durationMs, "Allocated package hours"),
    0,
  );
}

function sumUsd(values: readonly number[]): number {
  return values.reduce((total, value) => total + toCents(value), 0) / 100;
}

function roundUsd(value: number): number {
  return toCents(value) / 100;
}

function toCents(value: number): number {
  return Math.round(assertFiniteNonNegative(value, "Labor cost") * 100);
}

function toHours(milliseconds: number, label: string): number {
  return Math.round(
    (assertFiniteNonNegative(milliseconds, label) / millisecondsPerHour) * 100,
  ) / 100;
}

function assertFiniteNonNegative(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a finite nonnegative number.`);
  }
  return value;
}

function assertDateRange(dateRange: ReportExportDateRange): void {
  assertValidDate(dateRange.startDate, "Start date");
  assertValidDate(dateRange.endDate, "End date");
  if (dateRange.startDate > dateRange.endDate) {
    throw new RangeError("Start date must be on or before end date.");
  }
}

function assertValidDate(value: string, label: string): void {
  if (!isValidReportDate(value)) {
    throw new RangeError(`${label} must be a valid YYYY-MM-DD date.`);
  }
}

function dateAsIsoDate(value: Date, label: string): string {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new RangeError(`${label} must be a valid date.`);
  }
  return value.toISOString().slice(0, 10);
}

function getProject(
  projectId: string,
  projectsById: ReadonlyMap<string, ReportExportProject>,
): ReportExportProject {
  const project = projectsById.get(projectId);
  if (!project) {
    throw new RangeError(
      "Report data references a project outside the selected company scope.",
    );
  }
  return project;
}

function packageKey(projectId: string, workPackageId: string): string {
  return `${projectId}\u0000${workPackageId}`;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function serializeCsvCell(value: ReportExportCell): string {
  let cell = value === null ? "" : String(value);
  if (typeof value === "string" && /^[\t\r\n ]*[=+\-@]/.test(value)) {
    cell = `'${cell}`;
  }
  return `"${cell.replace(/"/g, '""')}"`;
}
