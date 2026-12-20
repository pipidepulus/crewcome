"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  WORKER_TYPES,
  formatWorkerTypeLabel,
  type WorkerType,
} from "@/lib/worker-types";
import type { WorkPackageLaborAssignment } from "@/lib/models/work-package";

type WorkPackageUnit = "CY" | "SF" | "ST" | "LF" | "EA";

export interface AdminWorkPackage {
  id: string;
  name: string;
  unit: WorkPackageUnit;
  plannedQuantity: number;
  targetHours: number;
  primaryWorkerType?: WorkerType;
  subZoneId?: string;
  laborSchedule?: WorkPackageLaborAssignment[];
  activityWindowStart: string;
  activityWindowEnd: string;
  updatedAt: string;
}

interface WorkPackageSubZone {
  zoneId: string;
  name: string;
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

function WorkPackageEditor({
  projectId,
  subZones,
  initialPackage,
  onCancel,
  onSaved,
}: {
  projectId: string;
  subZones: WorkPackageSubZone[];
  initialPackage?: AdminWorkPackage;
  onCancel?: () => void;
  onSaved: () => void;
}) {
  const router = useRouter();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const isEditing = initialPackage !== undefined;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const formData = new FormData(event.currentTarget);
    const plannedQuantity = Number(formData.get("plannedQuantity"));
    const targetHours = Number(formData.get("targetHours"));
    if (!Number.isFinite(plannedQuantity) || plannedQuantity <= 0) {
      setErrorMessage("Planned quantity must be greater than zero.");
      return;
    }
    if (!Number.isFinite(targetHours) || targetHours <= 0) {
      setErrorMessage("Target hours must be greater than zero.");
      return;
    }

    const primaryWorkerType = String(formData.get("primaryWorkerType") ?? "");
    const subZoneId = String(formData.get("subZoneId") ?? "");
    const body = {
      name: String(formData.get("name") ?? ""),
      unit: String(formData.get("unit") ?? ""),
      plannedQuantity,
      targetHours,
      ...(primaryWorkerType ? { primaryWorkerType } : {}),
      ...(subZoneId ? { subZoneId } : {}),
      activityWindowStart: String(
        formData.get("activityWindowStart") ?? "",
      ),
      activityWindowEnd: String(formData.get("activityWindowEnd") ?? ""),
      ...(initialPackage
        ? { expectedUpdatedAt: initialPackage.updatedAt }
        : {}),
    };

    setSubmitting(true);
    try {
      const endpoint = initialPackage
        ? `/api/admin/projects/${encodeURIComponent(projectId)}/work-packages/${encodeURIComponent(initialPackage.id)}`
        : `/api/admin/projects/${encodeURIComponent(projectId)}/work-packages`;
      const response = await fetch(endpoint, {
        method: isEditing ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(
          readApiError(payload) ??
            `Unable to ${isEditing ? "save" : "create"} the work package.`,
        );
      }

      onSaved();
      router.refresh();
    } catch (cause) {
      setErrorMessage(
        cause instanceof Error
          ? cause.message
          : `Unable to ${isEditing ? "save" : "create"} the work package.`,
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      className="space-y-4 rounded-lg border border-border bg-background p-4"
      onSubmit={handleSubmit}
    >
      <h3 className="text-sm font-semibold">
        {isEditing
          ? `Edit ${initialPackage?.name ?? "work package"}`
          : "New work package"}
      </h3>
      {errorMessage ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {errorMessage}
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1.5 text-sm font-medium">
          Package name
          <input
            name="name"
            required
            maxLength={120}
            defaultValue={initialPackage?.name}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          Unit
          <select
            name="unit"
            required
            defaultValue={initialPackage?.unit ?? "CY"}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {(["CY", "SF", "ST", "LF", "EA"] satisfies WorkPackageUnit[]).map(
              (unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ),
            )}
          </select>
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          Planned quantity
          <input
            name="plannedQuantity"
            type="number"
            min="0.01"
            step="0.01"
            inputMode="decimal"
            required
            defaultValue={initialPackage?.plannedQuantity}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          Target labor hours
          <input
            name="targetHours"
            type="number"
            min="0.01"
            step="0.01"
            inputMode="decimal"
            required
            defaultValue={initialPackage?.targetHours}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          Primary worker type
          <select
            name="primaryWorkerType"
            required={!isEditing || Boolean(initialPackage?.primaryWorkerType)}
            defaultValue={initialPackage?.primaryWorkerType ?? ""}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">Not set</option>
            {WORKER_TYPES.map((workerType) => (
              <option key={workerType} value={workerType}>
                {formatWorkerTypeLabel(workerType)}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          Jobsite sub-zone
          <select
            name="subZoneId"
            defaultValue={initialPackage?.subZoneId ?? ""}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">No sub-zone</option>
            {subZones.map(({ zoneId, name }) => (
              <option key={zoneId} value={zoneId}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          Reference window start
          <input
            name="activityWindowStart"
            type="date"
            required
            defaultValue={initialPackage?.activityWindowStart.slice(0, 10)}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          Reference window end
          <input
            name="activityWindowEnd"
            type="date"
            required
            defaultValue={initialPackage?.activityWindowEnd.slice(0, 10)}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      </div>
      <div className="flex flex-col-reverse justify-end gap-2 sm:flex-row">
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-10 items-center justify-center rounded-md border border-input px-4 text-sm font-medium hover:bg-muted/50"
          >
            Cancel
          </button>
        ) : null}
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting
            ? isEditing
              ? "Saving package…"
              : "Creating package…"
            : isEditing
              ? "Save work package"
              : "Create work package"}
        </button>
      </div>
    </form>
  );
}

export function WorkPackageManager({
  projectId,
  workPackages,
  subZones,
}: {
  projectId: string;
  workPackages: AdminWorkPackage[];
  subZones: WorkPackageSubZone[];
}) {
  const [editingPackageId, setEditingPackageId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const editingPackage = workPackages.find(
    ({ id }) => id === editingPackageId,
  );

  function handleSaved(message: string): void {
    setSuccessMessage(message);
    setEditingPackageId(null);
  }

  return (
    <section className="space-y-5 rounded-lg border border-border bg-card p-5 shadow-sm">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
          Project delivery
        </p>
        <h2 className="text-2xl font-semibold tracking-tight">Work packages</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Define package scope, primary worker type, target labor hours, and
          reference activity windows. Daily worker assignments are planned in
          the next step.
        </p>
      </header>
      {successMessage ? (
        <p
          role="status"
          className="rounded-md border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-foreground"
        >
          {successMessage}
        </p>
      ) : null}
      {workPackages.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
          No work packages have been added to this project.
        </p>
      ) : (
        <ul className="space-y-3">
          {workPackages.map((workPackage) => (
            <li
              key={workPackage.id}
              className="space-y-3 rounded-lg border border-border bg-background p-4"
            >
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                <div className="min-w-0 space-y-1">
                  <h3 className="font-semibold">{workPackage.name}</h3>
                  <p className="text-sm text-muted-foreground">
                    <span className="tabular-nums">
                      {workPackage.plannedQuantity.toFixed(2)}{" "}
                      {workPackage.unit}
                    </span>
                    {" · "}
                    <span className="tabular-nums">
                      {workPackage.targetHours.toFixed(2)} target LH
                    </span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {workPackage.primaryWorkerType
                      ? formatWorkerTypeLabel(workPackage.primaryWorkerType)
                      : "Primary worker type not set"}
                    {" · "}
                    {workPackage.activityWindowStart.slice(0, 10)}
                    {" to "}
                    {workPackage.activityWindowEnd.slice(0, 10)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSuccessMessage(null);
                    setEditingPackageId((current) =>
                      current === workPackage.id ? null : workPackage.id,
                    );
                  }}
                  className="inline-flex min-h-9 items-center justify-center rounded-md border border-input px-3 text-sm font-medium hover:bg-muted/50"
                >
                  {editingPackageId === workPackage.id ? "Cancel" : "Edit"}
                </button>
              </div>
              {editingPackageId === workPackage.id ? (
                <WorkPackageEditor
                  projectId={projectId}
                  subZones={subZones}
                  initialPackage={workPackage}
                  onCancel={() => setEditingPackageId(null)}
                  onSaved={() => handleSaved("Work package settings saved.")}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {!editingPackage ? (
        <WorkPackageEditor
          projectId={projectId}
          subZones={subZones}
          onSaved={() => handleSaved("Work package created.")}
        />
      ) : null}
    </section>
  );
}
