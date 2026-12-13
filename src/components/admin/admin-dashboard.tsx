"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  createColumnHelper,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import type {
  LaborCostResult,
  ProjectReportResponse,
} from "@/services/project-cost-report";

export interface AdminDashboardReport extends ProjectReportResponse {
  isDemoSeed: boolean;
}

const tableFeaturesConfig = tableFeatures({});
const column = createColumnHelper<
  typeof tableFeaturesConfig,
  AdminDashboardReport
>();
const columns = column.columns([
  column.accessor((report) => report.project.name, {
    id: "project",
    header: "Project",
    cell: ({ row }) => (
      <Link
        href={`/admin/projects/${encodeURIComponent(row.original.project.id)}`}
        className="font-medium text-foreground hover:text-primary"
      >
        <span className="flex items-center gap-2">
          {row.original.project.name}
          {row.original.isDemoSeed ? (
            <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Demo
            </span>
          ) : null}
        </span>
        <span className="mt-1 block text-xs text-muted-foreground">
          {row.original.project.code}
        </span>
      </Link>
    ),
  }),
  column.accessor((report) => report.project.status, {
    id: "status",
    header: "Status",
    cell: ({ getValue }) => (
      <span className="inline-flex items-center gap-2 text-sm capitalize text-muted-foreground">
        <span
          className={`size-2 rounded-full ${
            getValue() === "active" ? "bg-emerald-500" : "bg-slate-400"
          }`}
        />
        {getValue()}
      </span>
    ),
  }),
  column.accessor((report) => report.laborHours.approved, {
    id: "approvedHours",
    header: "Approved LH",
    cell: ({ getValue }) => (
      <span className="tabular-nums">{formatHours(getValue())}</span>
    ),
  }),
  column.accessor(
    (report) =>
      report.costs.planned.status === "available"
        ? report.costs.planned.totalCostUsd
        : null,
    {
      id: "plannedCost",
      header: "Planned cost",
      cell: ({ row }) => <CostValue result={row.original.costs.planned} />,
    },
  ),
  column.accessor(
    (report) =>
      report.costs.actual.status === "available"
        ? report.costs.actual.totalCostUsd
        : null,
    {
      id: "actualCost",
      header: "Actual cost",
      cell: ({ row }) => <CostValue result={row.original.costs.actual} />,
    },
  ),
  column.accessor(
    (report) =>
      report.costs.trend.status === "available"
        ? report.costs.trend.deltaUsd
        : null,
    {
      id: "costTrend",
      header: "7-day cost change",
      cell: ({ row }) => {
        const { trend } = row.original.costs;
        return trend.status === "available" ? (
          <span className="tabular-nums">
            {formatSignedCurrency(trend.deltaUsd)}
          </span>
        ) : (
          <span
            className="text-xs text-muted-foreground"
            aria-label="Cost comparison unavailable"
          >
            Unavailable
          </span>
        );
      },
    },
  ),
]);

const currencyFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const compactCurrencyFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});
const hoursFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatCurrency(value: number): string {
  return currencyFormatter.format(value);
}

function formatSignedCurrency(value: number): string {
  return `${value > 0 ? "+" : ""}${formatCurrency(value)}`;
}

function formatHours(value: number): string {
  return `${hoursFormatter.format(value)} LH`;
}

function unavailableCostReason(result: Extract<LaborCostResult, { status: "unavailable" }>): string {
  switch (result.reason) {
    case "missing_plan":
      return "No planned labor hours are available.";
    case "missing_worker_type":
      return "A work package is missing its worker type.";
    case "missing_rate":
      return "A work package has no matching project rate.";
    case "missing_shift_attribution":
      return "Historical shift rates unavailable.";
    case "incomplete_shift_attribution":
      return "Shift rate attribution is incomplete.";
  }
}

function CostValue({ result }: { result: LaborCostResult }) {
  if (result.status === "unavailable") {
    return (
      <span
        className="text-sm text-muted-foreground"
        aria-label={unavailableCostReason(result)}
        title={unavailableCostReason(result)}
      >
        Unavailable
      </span>
    );
  }

  return (
    <span className="tabular-nums">{formatCurrency(result.totalCostUsd)}</span>
  );
}

function sumAvailableCost(
  reports: readonly AdminDashboardReport[],
  select: (report: AdminDashboardReport) => LaborCostResult,
): number | null {
  if (reports.length === 0) return 0;
  const costs = reports.map(select);
  if (costs.some((result) => result.status === "unavailable")) return null;
  return costs.reduce(
    (total, result) =>
      total +
      (result.status === "available" ? result.totalCostUsd : 0),
    0,
  );
}

function MetricCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <article className="rounded-lg border border-border bg-card p-5 shadow-sm">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-3 text-2xl font-semibold tracking-tight tabular-nums">
        {value}
      </p>
      <p className="mt-2 text-xs text-muted-foreground">{detail}</p>
    </article>
  );
}

export function AdminDashboard({
  reports,
}: {
  reports: AdminDashboardReport[];
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const filteredReports = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase();
    return reports.filter((report) => {
      const matchesStatus =
        statusFilter === "all" || report.project.status === statusFilter;
      const matchesSearch =
        normalizedSearch.length === 0 ||
        `${report.project.name} ${report.project.code}`
          .toLocaleLowerCase()
          .includes(normalizedSearch);
      return matchesStatus && matchesSearch;
    });
  }, [reports, search, statusFilter]);
  const table = useTable({
    key: "admin-project-portfolio",
    features: tableFeaturesConfig,
    columns,
    data: filteredReports,
  });

  if (reports.length === 0) {
    return (
      <section className="rounded-lg border border-dashed border-border bg-card px-6 py-14 text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
          Company workspace
        </p>
        <h2 className="mt-3 text-2xl font-semibold">
          No projects have been set up yet.
        </h2>
        <p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">
          Start with a project profile, then add its work packages, crew, and
          labor rates.
        </p>
        <Link
          href="/admin/projects/new"
          className="mt-6 inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Create project
        </Link>
      </section>
    );
  }

  const activeProjects = reports.filter(
    ({ project }) => project.status === "active",
  ).length;
  const approvedHours = reports.reduce(
    (total, report) => total + report.laborHours.approved,
    0,
  );
  const currentHours = reports.reduce(
    (total, report) => total + report.laborHours.currentPeriod,
    0,
  );
  const previousHours = reports.reduce(
    (total, report) => total + report.laborHours.previousPeriod,
    0,
  );
  const hoursDelta = currentHours - previousHours;
  const plannedCost = sumAvailableCost(reports, (report) => report.costs.planned);
  const actualCost = sumAvailableCost(reports, (report) => report.costs.actual);
  const currentActualCost = sumAvailableCost(
    reports,
    (report) => report.costs.currentPeriod,
  );
  const previousActualCost = sumAvailableCost(
    reports,
    (report) => report.costs.previousPeriod,
  );
  const actualTrend =
    currentActualCost === null || previousActualCost === null
      ? null
      : currentActualCost - previousActualCost;
  const uncostedProjectCount = reports.filter(
    ({ costs }) => costs.actual.status === "unavailable",
  ).length;
  const chartData = reports.map((report) => ({
    code: report.project.code,
    name: report.project.name,
    planned:
      report.costs.planned.status === "available"
        ? report.costs.planned.totalCostUsd
        : null,
    actual:
      report.costs.actual.status === "available"
        ? report.costs.actual.totalCostUsd
        : null,
  }));

  return (
    <div className="space-y-8">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
            Company operations
          </p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight">
            Executive overview
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Review approved labor, project cost, and jobsite activity across
            your company.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/exports"
            className="inline-flex min-h-10 items-center justify-center rounded-md border border-border bg-card px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            Reports &amp; exports
          </Link>
          <Link
            href="/admin/projects/new"
            className="inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Create project
          </Link>
        </div>
      </section>

      <section
        aria-label="Company performance metrics"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <MetricCard
          label="Active projects"
          value={String(activeProjects)}
          detail={`${reports.length} total company projects`}
        />
        <MetricCard
          label="Approved labor hours"
          value={formatHours(approvedHours)}
          detail={`${hoursDelta > 0 ? "+" : ""}${formatHours(
            hoursDelta,
          )} vs previous 7 project-local days`}
        />
        <MetricCard
          label="Planned direct cost"
          value={plannedCost === null ? "Unavailable" : formatCurrency(plannedCost)}
          detail="Current work-package plan; no historical plan snapshot is available."
        />
        <MetricCard
          label="Actual labor cost"
          value={actualCost === null ? "Unavailable" : formatCurrency(actualCost)}
          detail={
            actualTrend === null
              ? `7-day comparison unavailable; ${uncostedProjectCount} project(s) lack complete shift-rate attribution.`
              : `${formatSignedCurrency(actualTrend)} vs previous 7 project-local days`
          }
        />
      </section>

      <section className="rounded-lg border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-col gap-1">
          <h3 className="text-lg font-semibold">Planned vs. actual cost</h3>
          <p className="text-sm text-muted-foreground">
            Direct labor totals by project. Missing rate attribution is shown
            as unavailable, not estimated.
          </p>
        </div>
        <div className="mt-5 h-72 w-full">
          <BarChart
            responsive
            data={chartData}
            style={{ width: "100%", height: "100%" }}
            margin={{ top: 8, right: 12, bottom: 4, left: 8 }}
          >
            <CartesianGrid
              vertical={false}
              stroke="var(--border)"
              strokeDasharray="3 3"
            />
            <XAxis
              dataKey="code"
              tick={{ fontSize: 12 }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              width={76}
              tickFormatter={(value: number) =>
                compactCurrencyFormatter.format(value)
              }
              tick={{ fontSize: 11 }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              labelFormatter={(code) =>
                chartData.find((project) => project.code === code)?.name ?? code
              }
              formatter={(value) =>
                typeof value === "number" ? formatCurrency(value) : "Unavailable"
              }
              contentStyle={{
                borderRadius: "0.5rem",
                borderColor: "var(--border)",
                backgroundColor: "var(--card)",
                color: "var(--foreground)",
              }}
            />
            <Legend />
            <Bar
              dataKey="planned"
              name="Planned"
              fill="var(--chart-planned)"
              radius={[3, 3, 0, 0]}
            />
            <Bar
              dataKey="actual"
              name="Actual"
              fill="var(--chart-actual)"
              radius={[3, 3, 0, 0]}
            />
          </BarChart>
        </div>
      </section>

      <section className="overflow-hidden rounded-lg border border-border bg-card shadow-sm">
        <div className="flex flex-col gap-4 border-b border-border p-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h3 className="text-lg font-semibold">Project portfolio</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Project-level labor and cost status. Cost changes compare the
              latest seven days with the prior seven days in each project&apos;s
              time zone.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="sr-only" htmlFor="project-search">
              Search projects
            </label>
            <input
              id="project-search"
              aria-label="Search projects"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search project or code"
              className="h-10 min-w-56 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <label className="sr-only" htmlFor="project-status-filter">
              Filter projects by status
            </label>
            <select
              id="project-status-filter"
              aria-label="Filter projects by status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="planning">Planning</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
            </select>
          </div>
        </div>
        <div className="max-h-[32rem] overflow-auto">
          <table className="w-full min-w-[880px] border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10 bg-muted/95 text-xs uppercase tracking-wide text-muted-foreground backdrop-blur">
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <th
                      key={header.id}
                      scope="col"
                      className="border-b border-border px-4 py-3 font-semibold"
                    >
                      {header.isPlaceholder ? null : (
                        <table.FlexRender header={header} />
                      )}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-border">
              {table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  className="transition-colors hover:bg-muted/40"
                >
                  {row.getAllCells().map((cell) => (
                    <td
                      key={cell.id}
                      className="px-4 py-3 align-middle"
                    >
                      <table.FlexRender cell={cell} />
                    </td>
                  ))}
                </tr>
              ))}
              {filteredReports.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length}
                    className="px-4 py-10 text-center text-sm text-muted-foreground"
                  >
                    No projects match your filters.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
