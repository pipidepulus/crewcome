"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createColumnHelper,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import type {
  LaborCostResult,
  ProjectReportResponse,
} from "@/services/project-cost-report";
import type { ProjectStatus } from "@/lib/models/project";

export interface AdminDashboardReport extends ProjectReportResponse {
  isDemoSeed: boolean;
  statusBeforeArchive?: Exclude<ProjectStatus, "archived">;
}

type RestorableProjectStatus = Exclude<ProjectStatus, "archived">;
const restorableProjectStatuses: RestorableProjectStatus[] = [
  "planning",
  "active",
  "completed",
];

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
      <div className="space-y-2">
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
        <ProjectStatusAction
          key={row.original.project.id}
          report={row.original}
        />
      </div>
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

function ProjectStatusAction({
  report,
}: {
  report: AdminDashboardReport;
}) {
  const router = useRouter();
  const [restoreStatus, setRestoreStatus] =
    useState<RestorableProjectStatus | "">("");
  const [isUpdating, setIsUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isArchived = report.project.status === "archived";
  const needsRestoreStatus = isArchived && !report.statusBeforeArchive;

  async function updateProjectStatus(): Promise<void> {
    if (
      !isArchived &&
      !window.confirm(
        `Archive "${report.project.name}"? Project history and linked records will be preserved.`,
      )
    ) {
      return;
    }

    if (needsRestoreStatus && !restoreStatus) {
      setError("Choose a status before restoring this project.");
      return;
    }

    setIsUpdating(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/projects/${encodeURIComponent(report.project.id)}/status`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(
            isArchived
              ? {
                  action: "restore",
                  ...(report.statusBeforeArchive
                    ? {}
                    : { restoreStatus }),
                }
              : { action: "archive" },
          ),
        },
      );
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw new Error("The server returned an invalid project status response.");
      }
      if (!response.ok) {
        const message =
          typeof body === "object" &&
          body !== null &&
          "error" in body &&
          typeof body.error === "string"
            ? body.error
            : "Unable to update project status.";
        throw new Error(message);
      }

      setRestoreStatus("");
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to update project status.",
      );
    } finally {
      setIsUpdating(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {needsRestoreStatus ? (
        <select
          aria-label={`Restore ${report.project.name} to status`}
          value={restoreStatus}
          onChange={(event) => {
            const nextStatus = restorableProjectStatuses.find(
              (status) => status === event.target.value,
            );
            setRestoreStatus(nextStatus ?? "");
          }}
          className="h-8 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">Choose status</option>
          {restorableProjectStatuses.map((status) => (
            <option key={status} value={status}>
              {status.charAt(0).toUpperCase() + status.slice(1)}
            </option>
          ))}
        </select>
      ) : isArchived && report.statusBeforeArchive ? (
        <span className="text-xs text-muted-foreground">
          Restores to {report.statusBeforeArchive}
        </span>
      ) : null}
      <button
        type="button"
        aria-label={`${isArchived ? "Restore" : "Archive"} ${report.project.name}`}
        disabled={isUpdating || (needsRestoreStatus && !restoreStatus)}
        onClick={() => void updateProjectStatus()}
        className="inline-flex min-h-8 items-center justify-center rounded-md border border-input px-2.5 text-xs font-medium text-foreground hover:bg-muted disabled:cursor-wait disabled:opacity-50"
      >
        {isUpdating ? "Saving..." : isArchived ? "Restore" : "Archive"}
      </button>
      {error ? (
        <p role="alert" className="basis-full text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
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

  return (
    <section className="overflow-hidden rounded-lg border border-border bg-card shadow-sm">
        <div className="flex flex-col gap-4 border-b border-border p-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h3 className="text-lg font-semibold">Project portfolio</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Review project labor and cost status, archive projects without
              deleting their records, and restore them from the Archived filter.
              Cost changes compare the latest seven days with the prior seven
              days in each project&apos;s time zone.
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
  );
}
