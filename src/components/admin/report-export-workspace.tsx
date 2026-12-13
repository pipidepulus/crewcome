"use client";

import { useState, type FormEvent } from "react";
import { useAdminProjects } from "./admin-shell";
import type {
  ReportExportCell,
  ReportExportTable,
  ReportExportType,
} from "@/services/report-export";

const reportOptions: Array<{ value: ReportExportType; label: string }> = [
  { value: "attendance_summary", label: "Attendance summary" },
  { value: "labor_cost_usd", label: "Labor cost (USD)" },
  { value: "package_productivity", label: "Package productivity" },
];

const reportTypes = new Set<string>(
  reportOptions.map(({ value }) => value),
);

function isReportExportType(value: string): value is ReportExportType {
  return reportTypes.has(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isReportExportTable(value: unknown): value is ReportExportTable {
  if (
    !isRecord(value) ||
    typeof value.reportType !== "string" ||
    !isReportExportType(value.reportType) ||
    !isRecord(value.dateRange) ||
    typeof value.dateRange.startDate !== "string" ||
    typeof value.dateRange.endDate !== "string" ||
    !Array.isArray(value.columns) ||
    !Array.isArray(value.rows)
  ) {
    return false;
  }

  const validColumns = value.columns.every(
    (column) =>
      isRecord(column) &&
      typeof column.key === "string" &&
      typeof column.label === "string",
  );
  const validRows = value.rows.every(
    (row) =>
      isRecord(row) &&
      Object.values(row).every(
        (cell) =>
          cell === null ||
          typeof cell === "string" ||
          typeof cell === "number",
      ),
  );

  return validColumns && validRows;
}

function getErrorMessage(payload: unknown): string | undefined {
  return isRecord(payload) && typeof payload.error === "string"
    ? payload.error
    : undefined;
}

function formatCell(value: ReportExportCell): string {
  return value === null ? "—" : String(value);
}

function isMetricColumn(key: string): boolean {
  return /Hours|Quantity|Usd|Count/.test(key);
}

export function ReportExportWorkspace() {
  const projects = useAdminProjects();
  const [reportType, setReportType] =
    useState<ReportExportType>("attendance_summary");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);
  const [preview, setPreview] = useState<ReportExportTable | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function buildQuery(format: "preview" | "csv" | "json"): URLSearchParams {
    const query = new URLSearchParams({
      reportType,
      startDate,
      endDate,
      format,
    });
    for (const projectId of selectedProjectIds) {
      query.append("projectId", projectId);
    }
    return query;
  }

  async function handlePreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsLoading(true);
    setError(null);
    setPreview(null);

    try {
      const response = await fetch(
        `/api/admin/exports?${buildQuery("preview").toString()}`,
        { headers: { Accept: "application/json" } },
      );
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(
          getErrorMessage(payload) ?? "Unable to load the report preview.",
        );
      }
      if (!isReportExportTable(payload)) {
        throw new Error("The server returned an invalid report preview.");
      }
      setPreview(payload);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to load the report preview.",
      );
    } finally {
      setIsLoading(false);
    }
  }

  function updateProjectSelection(projectId: string, checked: boolean) {
    setPreview(null);
    setSelectedProjectIds((current) =>
      checked
        ? [...new Set([...current, projectId])]
        : current.filter((selectedId) => selectedId !== projectId),
    );
  }

  function clearPreview() {
    setPreview(null);
    setError(null);
  }

  return (
    <div className="space-y-6">
      <section>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
          Company reporting
        </p>
        <h2 className="mt-2 text-3xl font-semibold tracking-tight">
          Reports &amp; exports
        </h2>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Preview normalized attendance, labor-cost, or package-productivity
          data, then download a CSV or JSON copy. Downloads are recorded in the
          company audit log.
        </p>
      </section>

      <form
        onSubmit={handlePreview}
        className="space-y-5 rounded-lg border border-border bg-card p-5 shadow-sm"
      >
        <div className="grid gap-4 md:grid-cols-3">
          <label className="space-y-2 text-sm font-medium">
            Report
            <select
              aria-label="Report type"
              required
              value={reportType}
              onChange={(event) => {
                if (isReportExportType(event.target.value)) {
                  setReportType(event.target.value);
                }
                clearPreview();
              }}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {reportOptions.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-2 text-sm font-medium">
            Start date
            <input
              aria-label="Start date"
              type="date"
              required
              value={startDate}
              onChange={(event) => {
                setStartDate(event.target.value);
                clearPreview();
              }}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
          <label className="space-y-2 text-sm font-medium">
            End date
            <input
              aria-label="End date"
              type="date"
              required
              value={endDate}
              onChange={(event) => {
                setEndDate(event.target.value);
                clearPreview();
              }}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Projects</legend>
          <p className="text-xs text-muted-foreground">
            Select one or more projects, or leave all unchecked to include every
            company project.
          </p>
          {projects.length === 0 ? (
            <p className="rounded-md border border-dashed border-border px-3 py-4 text-sm text-muted-foreground">
              No company projects are available for export.
            </p>
          ) : (
            <div className="grid max-h-48 gap-2 overflow-y-auto rounded-md border border-border p-3 sm:grid-cols-2 lg:grid-cols-3">
              {projects.map((project) => (
                <label
                  key={project.id}
                  className="flex items-start gap-2 rounded-md px-2 py-2 text-sm hover:bg-muted/50"
                >
                  <input
                    type="checkbox"
                    aria-label={`Project: ${project.name} (${project.code})`}
                    checked={selectedProjectIds.includes(project.id)}
                    onChange={(event) =>
                      updateProjectSelection(project.id, event.target.checked)
                    }
                    className="mt-0.5 size-4 accent-primary"
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {project.name}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {project.code}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={isLoading}
            className="inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoading ? "Loading preview..." : "Preview report"}
          </button>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      </form>

      {preview ? (
        <section
          aria-label="Report preview"
          className="overflow-hidden rounded-lg border border-border bg-card shadow-sm"
        >
          <div className="flex flex-col gap-3 border-b border-border p-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h3 className="text-lg font-semibold">Preview</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {preview.rows.length} {preview.rows.length === 1 ? "row" : "rows"}{" "}
                · {preview.dateRange.startDate} through{" "}
                {preview.dateRange.endDate}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(["csv", "json"] as const).map((format) => (
                <a
                  key={format}
                  href={`/api/admin/exports?${buildQuery(format).toString()}`}
                  className="inline-flex min-h-10 items-center justify-center rounded-md border border-border bg-background px-4 py-2 text-sm font-medium hover:bg-muted"
                >
                  Download {format.toUpperCase()}
                </a>
              ))}
            </div>
          </div>

          <div className="max-h-[36rem] overflow-auto">
            <table className="w-full min-w-[900px] border-collapse text-left text-sm">
              <thead className="sticky top-0 z-10 bg-muted/95 text-xs uppercase tracking-wide text-muted-foreground backdrop-blur">
                <tr>
                  {preview.columns.map((column) => (
                    <th
                      key={column.key}
                      scope="col"
                      className="border-b border-border px-4 py-3 font-semibold"
                    >
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {preview.rows.map((row, rowIndex) => (
                  <tr
                    key={`${preview.reportType}-${rowIndex}`}
                    className="transition-colors hover:bg-muted/40"
                  >
                    {preview.columns.map((column) => (
                      <td
                        key={column.key}
                        className={`px-4 py-3 align-middle ${
                          isMetricColumn(column.key) ? "tabular-nums" : ""
                        }`}
                      >
                        {formatCell(row[column.key] ?? null)}
                      </td>
                    ))}
                  </tr>
                ))}
                {preview.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={preview.columns.length}
                      className="px-4 py-10 text-center text-sm text-muted-foreground"
                    >
                      No report rows match these filters.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
