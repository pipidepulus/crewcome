import Link from "next/link";
import { DailyCostConsolidationForm } from "./daily-cost-consolidation-form";
import { HistoricalRateCorrectionForm } from "./historical-rate-correction-form";
import { ProjectSiteMap, type ProjectSitePin } from "./project-site-map";
import type { ProjectPolygon, ProjectStatus } from "@/lib/models/project";
import type { WorkPackageUnit } from "@/lib/models/work-package";
import type { WorkerType } from "@/lib/worker-types";
import type {
  LaborCostResult,
  ProjectReportResponse,
} from "@/services/project-cost-report";

export interface AdminProjectWorkspaceData {
  project: {
    id: string;
    name: string;
    code: string;
    status: ProjectStatus;
    isDemoSeed: boolean;
    usZipCode: string;
    usStateCode: string;
    timeZone: string;
    supervisorId: string;
    assignedWorkerIds: string[];
    geofence: ProjectPolygon;
  };
  report: ProjectReportResponse;
  workPackages: Array<{
    id: string;
    name: string;
    unit: WorkPackageUnit;
    plannedQuantity: number;
    targetHours: number;
    primaryWorkerType?: WorkerType;
    plannedCost: LaborCostResult;
    actualCost:
      | { status: "available"; totalCostUsd: number }
      | { status: "unavailable"; reason: "needs_review" | "no_confirmed_allocation" };
  }>;
  attendance: Array<{
    id: string;
    workerId: string;
    isSupervisor: boolean;
    workDate: string;
    approvedHours: number;
    allocatedHours: number;
    unallocatedHours: number;
    allocatedPackageHours: Array<{
      workPackageId: string;
      durationMs: number;
    }>;
    updatedAt: string;
    shiftCost: LaborCostResult;
    currentConsolidation?: {
      status: "confirmed" | "needs_review";
      packageCosts: Array<{ workPackageId: string; costUsd: number }>;
      unallocatedCostUsd: number;
    };
    gpsFlags: Array<{
      lowAccuracy: boolean;
      outsidePerimeter: boolean;
      accuracyMeters: number;
    }>;
  }>;
  gpsPins: ProjectSitePin[];
}

const currencyFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const numberFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const millisecondsPerHour = 60 * 60 * 1000;

function formatHours(milliseconds: number): string {
  return `${numberFormatter.format(milliseconds / millisecondsPerHour)} LH`;
}

function unavailableCostText(result: LaborCostResult): string {
  if (result.status === "available") return currencyFormatter.format(result.totalCostUsd);
  switch (result.reason) {
    case "missing_plan":
      return "No plan";
    case "missing_worker_type":
      return "Worker type required";
    case "missing_rate":
      return "Rate required";
    case "missing_shift_attribution":
      return "Historical shift rates unavailable";
    case "incomplete_shift_attribution":
      return "Shift rate review required";
  }
}

function GpsStatus({
  flags,
}: {
  flags: AdminProjectWorkspaceData["attendance"][number]["gpsFlags"];
}) {
  if (flags.some(({ lowAccuracy, outsidePerimeter }) => lowAccuracy && outsidePerimeter)) {
    return (
      <span className="rounded-full bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700">
        GPS alert
      </span>
    );
  }
  if (flags.some(({ lowAccuracy, outsidePerimeter }) => lowAccuracy || outsidePerimeter)) {
    return (
      <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
        GPS review
      </span>
    );
  }
  return (
    <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800">
      No GPS flags
    </span>
  );
}

function CostPanel({
  label,
  result,
}: {
  label: string;
  result: LaborCostResult;
}) {
  return (
    <div className="rounded-md border border-border p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className="mt-2 text-lg font-semibold tabular-nums"
        aria-label={
          result.status === "unavailable"
            ? unavailableCostText(result)
            : undefined
        }
      >
        {unavailableCostText(result)}
      </p>
    </div>
  );
}

export function AdminProjectWorkspace({
  project,
  report,
  workPackages,
  attendance,
  gpsPins,
}: AdminProjectWorkspaceData) {
  const flaggedCount = attendance.reduce(
    (total, record) =>
      total +
      record.gpsFlags.filter(
        ({ lowAccuracy, outsidePerimeter }) =>
          lowAccuracy || outsidePerimeter,
      ).length,
    0,
  );
  const supervisorHours = attendance
    .filter(({ isSupervisor }) => isSupervisor)
    .reduce((total, record) => total + record.approvedHours, 0);

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <span>Project</span>
            <span>·</span>
            <span>{project.code}</span>
            {project.isDemoSeed ? (
              <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                Demo
              </span>
            ) : null}
            <span className="rounded-full bg-muted px-2 py-0.5 normal-case">
              {project.status}
            </span>
          </div>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight">
            {project.name}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {project.usZipCode}, {project.usStateCode} · {project.timeZone} ·{" "}
            {project.assignedWorkerIds.length} assigned worker
            {project.assignedWorkerIds.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/admin/projects/${encodeURIComponent(project.id)}/settings`}
            className="inline-flex min-h-10 items-center justify-center rounded-md border border-border bg-card px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            Project settings
          </Link>
          <Link
            href={`/admin/projects/${encodeURIComponent(project.id)}/quotes`}
            className="inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Price research
          </Link>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <CostPanel label="Planned direct labor" result={report.costs.planned} />
        <CostPanel label="Actual direct labor" result={report.costs.actual} />
        <article className="rounded-lg border border-border bg-card p-5 shadow-sm">
          <p className="text-sm font-medium text-muted-foreground">
            Approved labor hours
          </p>
          <p className="mt-3 text-2xl font-semibold tabular-nums">
            {formatHours(report.laborHours.approved * millisecondsPerHour)}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            {formatHours(supervisorHours)} approved for the assigned supervisor
          </p>
        </article>
        <article className="rounded-lg border border-border bg-card p-5 shadow-sm">
          <p className="text-sm font-medium text-muted-foreground">
            GPS review flags
          </p>
          <p className="mt-3 text-2xl font-semibold tabular-nums">
            {flaggedCount}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            Review evidence; geofence presence is not proof of work.
          </p>
        </article>
      </section>

      <section className="grid gap-4 xl:grid-cols-[1.4fr_0.8fr]">
        <article className="rounded-lg border border-border bg-card p-5 shadow-sm">
          <div className="mb-4">
            <h3 className="text-lg font-semibold">Jobsite map</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Stored on-demand GPS submissions and the project perimeter.
            </p>
          </div>
          <ProjectSiteMap geofence={project.geofence} pins={gpsPins} />
        </article>
        <article className="rounded-lg border border-border bg-card p-5 shadow-sm">
          <h3 className="text-lg font-semibold">Cost comparison</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Current work-package plan and rate-attributed approved labor.
          </p>
          <div className="mt-4 grid gap-3">
            <CostPanel label="Planned direct cost" result={report.costs.planned} />
            <CostPanel label="Actual direct cost" result={report.costs.actual} />
            <div className="rounded-md border border-border p-4">
              <p className="text-xs font-medium text-muted-foreground">
                7-day comparison
              </p>
              <p className="mt-2 text-sm font-semibold tabular-nums">
                {report.costs.trend.status === "available"
                  ? `${report.costs.trend.deltaUsd > 0 ? "+" : ""}${currencyFormatter.format(report.costs.trend.deltaUsd)}`
                  : "Unavailable"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {report.dateRanges.current.startDate} –{" "}
                {report.dateRanges.current.endDate} vs. previous 7 days
              </p>
            </div>
          </div>
        </article>
      </section>

      <section className="overflow-hidden rounded-lg border border-border bg-card shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border p-5">
          <div>
            <h3 className="text-lg font-semibold">Work package productivity</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Quantities remain in their native units. Production reporting is
              not available yet.
            </p>
          </div>
          <Link
            href={`/admin/projects/${encodeURIComponent(project.id)}/settings`}
            className="text-sm font-medium text-primary hover:underline"
          >
            Manage work packages
          </Link>
        </div>
        <div className="overflow-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-muted/80 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Work package
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Planned quantity
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Target LH
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Planned cost
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Actual cost
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Production quantity
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {workPackages.map((workPackage) => (
                <tr key={workPackage.id}>
                  <td className="px-4 py-3 font-medium">
                    {workPackage.name}
                    {workPackage.primaryWorkerType ? (
                      <span className="mt-1 block text-xs font-normal text-muted-foreground">
                        {workPackage.primaryWorkerType.replaceAll("_", " ")}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    {numberFormatter.format(workPackage.plannedQuantity)}{" "}
                    {workPackage.unit}
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    {numberFormatter.format(workPackage.targetHours)}
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    {unavailableCostText(workPackage.plannedCost)}
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    {workPackage.actualCost.status === "available"
                      ? currencyFormatter.format(
                          workPackage.actualCost.totalCostUsd,
                        )
                      : workPackage.actualCost.reason === "needs_review"
                        ? "Admin review required"
                        : "No confirmed allocation"}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    Not reported
                  </td>
                </tr>
              ))}
              {workPackages.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-10 text-center text-sm text-muted-foreground"
                  >
                    No work packages have been added to this project.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <section className="overflow-hidden rounded-lg border border-border bg-card shadow-sm">
        <div className="border-b border-border p-5">
          <h3 className="text-lg font-semibold">Attendance &amp; GPS review</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Raw GPS telemetry is retained. Admin review of the assigned
            supervisor&apos;s own hours remains separate from supervisor review.
          </p>
        </div>
        <div className="overflow-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-muted/80 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Work date
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  User
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Approved LH
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Allocated LH
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Unallocated LH
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  GPS status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {attendance.map((record) => (
                <tr key={record.id}>
                  <td className="px-4 py-3 tabular-nums">{record.workDate}</td>
                  <td className="px-4 py-3">
                    <span className="font-medium">
                      {record.isSupervisor ? "Assigned supervisor" : "Worker"}
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {record.workerId}
                    </span>
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    {formatHours(record.approvedHours)}
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    {formatHours(record.allocatedHours)}
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    {formatHours(record.unallocatedHours)}
                  </td>
                  <td className="px-4 py-3">
                    <GpsStatus flags={record.gpsFlags} />
                    {record.gpsFlags.length > 0 ? (
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {record.gpsFlags.map((flag) => (
                          <span key={`${flag.accuracyMeters}-${flag.lowAccuracy}-${flag.outsidePerimeter}`}>
                            {flag.lowAccuracy
                              ? `Low accuracy (${numberFormatter.format(flag.accuracyMeters)} m)`
                              : null}
                            {flag.lowAccuracy && flag.outsidePerimeter ? " · " : null}
                            {flag.outsidePerimeter ? "Outside perimeter" : null}
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
              {attendance.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-10 text-center text-sm text-muted-foreground"
                  >
                    No attendance records are available for this project.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      {attendance.some(({ approvedHours }) => approvedHours > 0) ? (
        <section className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-sm">
          <div>
            <h3 className="text-lg font-semibold">
              Daily labor cost consolidation
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Confirm an audited package and unallocated cost split for each
              approved day. Historic shifts without rate attribution cannot be
              costed. Admins can correct stored shift rates with a reason;
              confirmed cost splits then require review.
            </p>
          </div>
          <div className="space-y-3">
            {attendance
              .filter(({ approvedHours }) => approvedHours > 0)
              .map((record) => (
                <div key={record.id} className="space-y-3">
                  <DailyCostConsolidationForm
                    projectId={project.id}
                    recordId={record.id}
                    workDate={record.workDate}
                    workerLabel={
                      record.isSupervisor
                        ? "Assigned supervisor"
                        : `Worker ${record.workerId}`
                    }
                    expectedUpdatedAt={record.updatedAt}
                    approvedHours={record.approvedHours}
                    shiftCost={record.shiftCost}
                    allocations={record.allocatedPackageHours}
                    unallocatedHours={record.unallocatedHours}
                    workPackages={workPackages.map(({ id, name }) => ({
                      id,
                      name,
                    }))}
                    currentConsolidation={record.currentConsolidation}
                  />
                  <HistoricalRateCorrectionForm
                    projectId={project.id}
                    recordId={record.id}
                    workDate={record.workDate}
                    workerLabel={
                      record.isSupervisor
                        ? "Assigned supervisor"
                        : `Worker ${record.workerId}`
                    }
                  />
                </div>
              ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
