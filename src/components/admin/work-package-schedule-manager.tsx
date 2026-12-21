"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  getDailyCapacityIssueForScheduleAddition,
  getWorkPackageLaborPlanIssues,
  type WorkPackageLaborPlanIssue,
  type WorkPackageLaborPlan,
  type WorkPackagePlanWorker,
} from "@/lib/work-package-capacity";
import type { WorkPackageLaborAssignment } from "@/lib/models/work-package";
import { formatWorkerTypeLabel } from "@/lib/worker-types";
import type { AdminWorkPackage } from "./work-package-manager";

interface ScheduleWorker extends WorkPackagePlanWorker {
  name: string;
  email: string;
  isActive?: boolean;
}

const hourFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 12,
});

function formatHours(hours: number): string {
  return hourFormatter.format(hours);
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

function sameSchedule(
  first: readonly WorkPackageLaborAssignment[],
  second: readonly WorkPackageLaborAssignment[],
): boolean {
  return (
    first.length === second.length &&
    first.every(
      (assignment, index) =>
        assignment.workerId === second[index]?.workerId &&
        assignment.workDate === second[index]?.workDate &&
        assignment.plannedHours === second[index]?.plannedHours,
    )
  );
}

function createScheduleMap(
  workPackages: readonly AdminWorkPackage[],
): Record<string, WorkPackageLaborAssignment[]> {
  return Object.fromEntries(
    workPackages.map(({ id, laborSchedule }) => [
      id,
      (laborSchedule ?? []).map((assignment) => ({ ...assignment })),
    ]),
  );
}

function describeIssue(
  issue: WorkPackageLaborPlanIssue,
  workPackagesById: Map<string, AdminWorkPackage>,
  workersById: Map<string, ScheduleWorker>,
): string {
  const packageName =
    workPackagesById.get("packageId" in issue ? issue.packageId : "")?.name ??
    "Work package";
  const workerName =
    workersById.get("workerId" in issue ? issue.workerId : "")?.name ??
    ("workerId" in issue ? issue.workerId : "Worker");

  switch (issue.code) {
    case "package-under-scheduled":
      return `${packageName} has ${formatHours(issue.scheduledHours)} of ${formatHours(issue.targetHours)} target labor hours scheduled. Schedule ${formatHours(issue.remainingHours)} more hours before review.`;
    case "missing-primary-worker-type":
      return `${packageName} needs a primary worker type before workers can be scheduled.`;
    case "worker-not-found":
      return `${packageName}: worker ${issue.workerId} could not be found. Remove or replace this schedule entry.`;
    case "worker-not-assigned":
      return `${packageName}: ${workerName} is not assigned to this project. Assign the worker or remove this schedule entry.`;
    case "worker-type-mismatch":
      return `${packageName}: ${workerName} does not match the package's primary worker type.`;
    case "invalid-work-date":
      return `${packageName}: enter a valid work date for ${workerName}.`;
    case "invalid-planned-hours":
      return `${packageName}: planned hours for ${workerName} must be greater than zero.`;
    case "daily-capacity-exceeded": {
      const packageNames = issue.packageIds
        .map((id) => workPackagesById.get(id)?.name)
        .filter((name): name is string => Boolean(name));
      const packageDescription =
        packageNames.length > 0 ? ` across ${packageNames.join(" and ")}` : "";
      return `${workerName} has ${formatHours(issue.scheduledHours)} planned hours on ${issue.workDate}${packageDescription}; the daily limit is ${formatHours(issue.maxDailyHoursPerWorker)}. Reduce hours or move an assignment.`;
    }
  }
}

function PackageScheduleEditor({
  projectId,
  workPackage,
  schedule,
  isDirty,
  workers,
  maxDailyHoursPerWorker,
  validateScheduleAddition,
  onScheduleChange,
  onSaved,
}: {
  projectId: string;
  workPackage: AdminWorkPackage;
  schedule: WorkPackageLaborAssignment[];
  isDirty: boolean;
  workers: ScheduleWorker[];
  maxDailyHoursPerWorker: number;
  validateScheduleAddition: (
    assignment: WorkPackageLaborAssignment,
  ) => string | null;
  onScheduleChange: (schedule: WorkPackageLaborAssignment[]) => void;
  onSaved: (
    packageId: string,
    schedule: WorkPackageLaborAssignment[],
  ) => void;
}) {
  const router = useRouter();
  const [workerId, setWorkerId] = useState("");
  const [workDate, setWorkDate] = useState("");
  const [plannedHours, setPlannedHours] = useState("8");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const eligibleWorkers = workers.filter(
    (worker) =>
      (worker.workerType ?? worker.trade) === workPackage.primaryWorkerType,
  );

  function addAssignment(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setErrorMessage(null);
    const hours = Number(plannedHours);
    if (!workerId || !workDate || !Number.isFinite(hours) || hours <= 0) {
      setErrorMessage("Select a worker, date, and positive planned hours.");
      return;
    }

    const assignment = { workerId, workDate, plannedHours: hours };
    const capacityError = validateScheduleAddition(assignment);
    if (capacityError) {
      setErrorMessage(capacityError);
      return;
    }

    onScheduleChange([...schedule, assignment]);
    setWorkDate("");
    setPlannedHours("8");
  }

  async function saveSchedule(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    setSaving(true);
    try {
      const endpoint = `/api/admin/projects/${encodeURIComponent(projectId)}/work-packages/${encodeURIComponent(workPackage.id)}`;
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: workPackage.name,
          unit: workPackage.unit,
          plannedQuantity: workPackage.plannedQuantity,
          targetHours: workPackage.targetHours,
          ...(workPackage.primaryWorkerType
            ? { primaryWorkerType: workPackage.primaryWorkerType }
            : {}),
          ...(workPackage.subZoneId
            ? { subZoneId: workPackage.subZoneId }
            : {}),
          activityWindowStart: workPackage.activityWindowStart.slice(0, 10),
          activityWindowEnd: workPackage.activityWindowEnd.slice(0, 10),
          laborSchedule: schedule,
          expectedUpdatedAt: workPackage.updatedAt,
        }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(
          readApiError(payload) ?? "Unable to save the labor schedule.",
        );
      }

      onSaved(workPackage.id, schedule);
      router.refresh();
    } catch (cause) {
      setErrorMessage(
        cause instanceof Error
          ? cause.message
          : "Unable to save the labor schedule.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <article className="space-y-4 rounded-lg border border-border bg-background p-4">
      <header className="space-y-1">
        <h3 className="font-semibold">{workPackage.name}</h3>
        <p className="text-sm text-muted-foreground">
          {formatHours(workPackage.targetHours)} target labor hours
          {workPackage.primaryWorkerType
            ? ` · ${formatWorkerTypeLabel(workPackage.primaryWorkerType)}`
            : ""}
        </p>
        <p className="text-xs text-muted-foreground">
          Work dates are entered explicitly. The activity window does not
          create worker assignments.
        </p>
      </header>

      {errorMessage ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {errorMessage}
        </p>
      ) : null}

      {schedule.length > 0 ? (
        <ul className="space-y-2">
          {schedule.map((assignment, index) => {
            const worker = workers.find(
              ({ id }) => id === assignment.workerId,
            );
            return (
              <li
                key={`${assignment.workerId}:${assignment.workDate}:${index}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm"
              >
                <span>
                  {worker?.name ?? assignment.workerId}
                  {" · "}
                  {assignment.workDate}
                  {" · "}
                  {formatHours(assignment.plannedHours)} hours
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage(null);
                    onScheduleChange(
                      schedule.filter((_, itemIndex) => itemIndex !== index),
                    );
                  }}
                  className="text-xs font-semibold text-destructive hover:underline"
                >
                  Remove
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-md border border-dashed border-border px-3 py-4 text-sm text-muted-foreground">
          No daily labor has been scheduled for this package.
        </p>
      )}

      {eligibleWorkers.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {workPackage.primaryWorkerType
            ? "Assign a worker with this trade to the project before scheduling this package."
            : "Set a primary worker type in the work definition step before scheduling this package."}
        </p>
      ) : (
        <form
          onSubmit={addAssignment}
          className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-[1.4fr_1fr_1fr_auto]"
        >
          <label className="space-y-1 text-xs font-medium">
            Assigned worker
            <select
              required
              value={workerId}
              onChange={(event) => setWorkerId(event.target.value)}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">Choose worker</option>
              {eligibleWorkers.map((worker) => (
                <option key={worker.id} value={worker.id}>
                  {worker.name}
                  {worker.isActive === false ? " (inactive)" : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs font-medium">
            Work date
            <input
              type="date"
              required
              value={workDate}
              onChange={(event) => setWorkDate(event.target.value)}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            />
          </label>
          <label className="space-y-1 text-xs font-medium">
            Planned hours
            <input
              type="number"
              min="0.25"
              step="0.25"
              required
              value={plannedHours}
              onChange={(event) => setPlannedHours(event.target.value)}
              max={Math.min(24, maxDailyHoursPerWorker)}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm tabular-nums"
            />
          </label>
          <button
            type="submit"
            className="inline-flex min-h-10 items-center justify-center self-end rounded-md border border-input px-3 text-sm font-semibold hover:bg-muted/50"
          >
            Add
          </button>
        </form>
      )}

      <form onSubmit={saveSchedule} className="flex justify-end">
        <button
          type="submit"
          disabled={!isDirty || saving}
          className="inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? "Saving schedule…" : "Save schedule"}
        </button>
      </form>
    </article>
  );
}

export function WorkPackageScheduleManager({
  projectId,
  workPackages,
  workers,
  assignedWorkerIds,
  maxDailyHoursPerWorker,
  onScheduleStateChange,
}: {
  projectId: string;
  workPackages: AdminWorkPackage[];
  workers: ScheduleWorker[];
  assignedWorkerIds: string[];
  maxDailyHoursPerWorker: number;
  onScheduleStateChange: (
    issues: WorkPackageLaborPlanIssue[],
    hasUnsavedChanges: boolean,
  ) => void;
}) {
  const initialSchedules = createScheduleMap(workPackages);
  const [draftSchedules, setDraftSchedules] = useState(initialSchedules);
  const [savedSchedules, setSavedSchedules] = useState(initialSchedules);
  const workPackagesById = new Map(
    workPackages.map((workPackage) => [workPackage.id, workPackage]),
  );
  const workersById = new Map(workers.map((worker) => [worker.id, worker]));
  const assignedIds = new Set(assignedWorkerIds);

  function getIssues(
    schedules: Record<string, WorkPackageLaborAssignment[]>,
  ): WorkPackageLaborPlanIssue[] {
    return getWorkPackageLaborPlanIssues({
      workPackages: getPlans(schedules),
      workers,
      assignedWorkerIds,
      maxDailyHoursPerWorker,
    });
  }

  function getPlans(
    schedules: Record<string, WorkPackageLaborAssignment[]>,
  ): WorkPackageLaborPlan[] {
    return workPackages.map((workPackage) => ({
      id: workPackage.id,
      name: workPackage.name,
      targetHours: workPackage.targetHours,
      primaryWorkerType: workPackage.primaryWorkerType,
      laborSchedule: schedules[workPackage.id] ?? [],
    }));
  }

  function getScheduleAdditionError(
    packageId: string,
    assignment: WorkPackageLaborAssignment,
  ): string | null {
    const issue = getDailyCapacityIssueForScheduleAddition({
      workPackages: getPlans(draftSchedules),
      workers,
      assignedWorkerIds,
      maxDailyHoursPerWorker,
      packageId,
      assignment,
    });
    return issue
      ? describeIssue(issue, workPackagesById, workersById)
      : null;
  }

  function hasUnsavedChanges(
    schedules: Record<string, WorkPackageLaborAssignment[]>,
    saved: Record<string, WorkPackageLaborAssignment[]>,
  ): boolean {
    return workPackages.some(
      ({ id }) =>
        !sameSchedule(schedules[id] ?? [], saved[id] ?? []),
    );
  }

  function updateSchedule(
    packageId: string,
    schedule: WorkPackageLaborAssignment[],
  ): void {
    const updatedSchedules = {
      ...draftSchedules,
      [packageId]: schedule,
    };
    setDraftSchedules(updatedSchedules);
    onScheduleStateChange(
      getIssues(updatedSchedules),
      hasUnsavedChanges(updatedSchedules, savedSchedules),
    );
  }

  function markSaved(
    packageId: string,
    schedule: WorkPackageLaborAssignment[],
  ): void {
    const updatedSavedSchedules = {
      ...savedSchedules,
      [packageId]: schedule,
    };
    setSavedSchedules(updatedSavedSchedules);
    onScheduleStateChange(
      getIssues(draftSchedules),
      hasUnsavedChanges(draftSchedules, updatedSavedSchedules),
    );
  }

  const issues = getIssues(draftSchedules);

  return (
    <section className="space-y-5 rounded-lg border border-border bg-card p-5 shadow-sm">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
          Crew planning
        </p>
        <h2 className="text-2xl font-semibold tracking-tight">
          Daily labor schedule
        </h2>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Schedule each package&apos;s target labor hours by assigned worker and
          calendar date. A worker can be planned for up to{" "}
          {formatHours(maxDailyHoursPerWorker)} hours per day across all packages.
        </p>
      </header>

      {issues.length > 0 ? (
        <ul
          role="alert"
          className="space-y-2 rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {issues.map((issue, index) => (
            <li key={`${issue.code}:${index}`}>
              {describeIssue(issue, workPackagesById, workersById)}
            </li>
          ))}
        </ul>
      ) : (
        <p
          role="status"
          className="rounded-md border border-primary/30 bg-primary/5 px-4 py-3 text-sm"
        >
          All package labor targets are scheduled within daily capacity.
        </p>
      )}

      {workPackages.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
          Define work packages before planning daily labor.
        </p>
      ) : (
        <div className="space-y-4">
          {workPackages.map((workPackage) => {
            const schedule = draftSchedules[workPackage.id] ?? [];
            return (
              <PackageScheduleEditor
                key={`${workPackage.id}:${workPackage.updatedAt}`}
                projectId={projectId}
                workPackage={workPackage}
                schedule={schedule}
                isDirty={
                  !sameSchedule(
                    schedule,
                    savedSchedules[workPackage.id] ?? [],
                  )
                }
                maxDailyHoursPerWorker={maxDailyHoursPerWorker}
                workers={workers.filter(({ id }) => assignedIds.has(id))}
                validateScheduleAddition={(assignment) =>
                  getScheduleAdditionError(workPackage.id, assignment)
                }
                onScheduleChange={(nextSchedule) =>
                  updateSchedule(workPackage.id, nextSchedule)
                }
                onSaved={markSaved}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}
