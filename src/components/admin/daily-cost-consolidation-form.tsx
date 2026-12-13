"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { LaborCostResult } from "@/services/project-cost-report";

interface PackageCost {
  workPackageId: string;
  costUsd: number;
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatHours(milliseconds: number): string {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(milliseconds / (60 * 60 * 1000));
}

function costUnavailableMessage(result: Exclude<LaborCostResult, { status: "available" }>): string {
  switch (result.reason) {
    case "missing_shift_attribution":
      return "Historical shift rates unavailable";
    case "incomplete_shift_attribution":
      return "Shift rate review required";
    case "missing_plan":
    case "missing_worker_type":
    case "missing_rate":
      return "Shift-derived cost unavailable";
  }
}

function readApiError(payload: unknown): string | null {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "error" in payload &&
    typeof payload.error === "string"
  ) {
    return payload.error;
  }
  return null;
}

export function DailyCostConsolidationForm({
  projectId,
  recordId,
  workDate,
  workerLabel,
  expectedUpdatedAt,
  approvedHours,
  shiftCost,
  allocations,
  unallocatedHours,
  workPackages,
  currentConsolidation,
}: {
  projectId: string;
  recordId: string;
  workDate: string;
  workerLabel: string;
  expectedUpdatedAt: string;
  approvedHours: number;
  shiftCost: LaborCostResult;
  allocations: Array<{ workPackageId: string; durationMs: number }>;
  unallocatedHours: number;
  workPackages: Array<{ id: string; name: string }>;
  currentConsolidation?: {
    status: "confirmed" | "needs_review";
    packageCosts: PackageCost[];
    unallocatedCostUsd: number;
  };
}) {
  const router = useRouter();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const allocatedHours = allocations.reduce(
    (total, allocation) => total + allocation.durationMs,
    0,
  );
  const hoursReconcile = allocatedHours + unallocatedHours === approvedHours;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const formData = new FormData(event.currentTarget);
    const packageCosts = allocations
      .filter(({ durationMs }) => durationMs > 0)
      .map(({ workPackageId }) => ({
        workPackageId,
        costUsd: Number(formData.get(`packageCost-${workPackageId}`)),
      }));
    const unallocatedCostUsd = Number(
      formData.get("unallocatedCostUsd"),
    );
    if (
      packageCosts.some(
        ({ costUsd }) => !Number.isFinite(costUsd) || costUsd < 0,
      ) ||
      !Number.isFinite(unallocatedCostUsd) ||
      unallocatedCostUsd < 0
    ) {
      setErrorMessage("Enter a non-negative cost for each allocation.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(
        `/api/admin/projects/${encodeURIComponent(projectId)}/attendance/${encodeURIComponent(recordId)}/cost-consolidation`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            expectedUpdatedAt,
            reason: String(formData.get("reason") ?? ""),
            packageCosts,
            unallocatedCostUsd,
          }),
        },
      );
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(
          readApiError(payload) ?? "Unable to save the cost allocation.",
        );
      }

      router.refresh();
    } catch (cause) {
      setErrorMessage(
        cause instanceof Error
          ? cause.message
          : "Unable to save the cost allocation.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const eligible =
    hoursReconcile && shiftCost.status === "available" && approvedHours > 0;
  const totalCost =
    shiftCost.status === "available"
      ? formatCurrency(shiftCost.totalCostUsd)
      : costUnavailableMessage(shiftCost);

  return (
    <details className="rounded-lg border border-border bg-background">
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm font-medium">
        <span>
          {workDate} · {workerLabel}
        </span>
        <span className="tabular-nums text-muted-foreground">
          {currentConsolidation?.status === "confirmed"
            ? "Confirmed"
            : "Needs confirmation"}
        </span>
      </summary>
      <div className="space-y-4 border-t border-border p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              Daily labor cost
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {totalCost}
            </p>
          </div>
          {shiftCost.status === "available" ? (
            <p className="text-xs text-muted-foreground">
              Package and unallocated costs must total {totalCost}.
            </p>
          ) : null}
        </div>

        {!hoursReconcile ? (
          <p role="alert" className="text-sm text-destructive">
            Attendance hours must reconcile before costs can be consolidated.
          </p>
        ) : null}
        {shiftCost.status !== "available" ? (
          <p className="text-sm text-muted-foreground">{totalCost}</p>
        ) : null}

        {eligible ? (
          <form className="space-y-4" onSubmit={handleSubmit}>
            {errorMessage ? (
              <p
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
              >
                {errorMessage}
              </p>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              {allocations
                .filter(({ durationMs }) => durationMs > 0)
                .map(({ workPackageId, durationMs }) => {
                  const workPackage = workPackages.find(
                    ({ id }) => id === workPackageId,
                  );
                  const currentCost =
                    currentConsolidation?.packageCosts.find(
                      (cost) => cost.workPackageId === workPackageId,
                    )?.costUsd;
                  return (
                    <label
                      key={workPackageId}
                      className="space-y-1.5 text-sm font-medium"
                    >
                      <span className="flex flex-wrap justify-between gap-2">
                        <span>
                          {workPackage?.name ?? "Unknown work package"}
                        </span>
                        <span className="font-normal tabular-nums text-muted-foreground">
                          {formatHours(durationMs)} allocated LH
                        </span>
                      </span>
                      <span className="flex items-center rounded-md border border-input bg-card px-3">
                        <span className="text-muted-foreground">$</span>
                        <input
                          name={`packageCost-${workPackageId}`}
                          type="number"
                          min="0"
                          step="0.01"
                          inputMode="decimal"
                          required
                          defaultValue={
                            currentCost ??
                            (shiftCost.totalCostUsd === 0 ? 0 : undefined)
                          }
                          aria-label={`Cost assigned to ${workPackage?.name ?? "unknown work package"}`}
                          className="h-10 w-full bg-transparent px-2 text-sm tabular-nums outline-none"
                        />
                      </span>
                    </label>
                  );
                })}
              <label className="space-y-1.5 text-sm font-medium">
                <span className="flex flex-wrap justify-between gap-2">
                  <span>Unallocated labor cost</span>
                  <span className="font-normal tabular-nums text-muted-foreground">
                    {formatHours(unallocatedHours)} unallocated LH
                  </span>
                </span>
                <span className="flex items-center rounded-md border border-input bg-card px-3">
                  <span className="text-muted-foreground">$</span>
                  <input
                    name="unallocatedCostUsd"
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    required
                    defaultValue={
                      currentConsolidation?.unallocatedCostUsd ??
                      (unallocatedHours === 0 || shiftCost.totalCostUsd === 0
                        ? 0
                        : undefined)
                    }
                    aria-label="Unallocated labor cost"
                    className="h-10 w-full bg-transparent px-2 text-sm tabular-nums outline-none"
                  />
                </span>
              </label>
            </div>
            <label className="block space-y-1.5 text-sm font-medium">
              Reason for this confirmation
              <textarea
                name="reason"
                required
                maxLength={500}
                className="min-h-20 w-full rounded-md border border-input bg-card px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting
                  ? "Saving allocation…"
                  : currentConsolidation?.status === "confirmed"
                    ? "Update cost allocation"
                    : "Confirm cost allocation"}
              </button>
            </div>
          </form>
        ) : null}
      </div>
    </details>
  );
}
