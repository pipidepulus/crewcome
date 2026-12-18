"use client";

import { useState, type FormEvent } from "react";
import { WORKER_TYPES, formatWorkerTypeLabel, type WorkerType } from "@/lib/worker-types";

export type CrewRole = "admin" | "supervisor" | "worker";

export interface CrewProfile {
  id: string;
  name: string;
  email: string;
  role: CrewRole;
  isActive: boolean;
  hasPwaLogin: boolean;
  trade?: WorkerType;
  workerType?: WorkerType;
}

export function readCrewApiError(payload: unknown): string | null {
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

export function parseCrewProfile(payload: unknown): CrewProfile | null {
  if (typeof payload !== "object" || payload === null) return null;

  const profile = payload as Record<string, unknown>;
  if (
    typeof profile.id !== "string" ||
    typeof profile.name !== "string" ||
    typeof profile.email !== "string" ||
    (profile.role !== "admin" &&
      profile.role !== "supervisor" &&
      profile.role !== "worker") ||
    typeof profile.isActive !== "boolean" ||
    typeof profile.hasPwaLogin !== "boolean"
  ) {
    return null;
  }

  const tradeValue = profile.trade ?? profile.workerType;
  const trade =
    typeof tradeValue === "string"
      ? WORKER_TYPES.find((workerType) => workerType === tradeValue)
      : undefined;
  if (tradeValue !== undefined && !trade) return null;

  return {
    id: profile.id,
    name: profile.name,
    email: profile.email,
    role: profile.role,
    isActive: profile.isActive,
    hasPwaLogin: profile.hasPwaLogin,
    ...(trade ? { trade, workerType: trade } : {}),
  };
}

export function CrewMemberForm({
  onCreated,
  onCancel,
  submitLabel = "Create crew profile",
}: {
  onCreated: (profile: CrewProfile) => void;
  onCancel?: () => void;
  submitLabel?: string;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Exclude<CrewRole, "admin">>("supervisor");
  const [trade, setTrade] = useState<WorkerType | "">("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (role === "worker" && !trade) {
      setErrorMessage("Select a trade for this worker.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/admin/crew", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          role,
          ...(role === "worker" ? { trade } : {}),
        }),
      });
      const payload: unknown = await response.json();
      const profile = parseCrewProfile(payload);
      if (!response.ok) {
        if (profile) {
          onCreated(profile);
          setName("");
          setEmail("");
          setRole("supervisor");
          setTrade("");
        }
        throw new Error(
          readCrewApiError(payload) ?? "Unable to create the crew profile.",
        );
      }

      if (!profile) {
        throw new Error("The crew profile was created but its details were invalid.");
      }

      onCreated(profile);
      setName("");
      setEmail("");
      setRole("supervisor");
      setTrade("");
      setSuccessMessage(`Invitation email sent to ${profile.email}.`);
    } catch (cause) {
      setErrorMessage(
        cause instanceof Error
          ? cause.message
          : "Unable to create the crew profile. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <label className="block space-y-1.5 text-sm font-medium">
        Name
        <input
          autoComplete="name"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </label>
      <label className="block space-y-1.5 text-sm font-medium">
        Email
        <input
          autoComplete="email"
          type="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </label>
      <label className="block space-y-1.5 text-sm font-medium">
        Role
        <select
          aria-label="Crew role"
          value={role}
          onChange={(event) => {
            if (event.target.value === "supervisor" || event.target.value === "worker") {
              setRole(event.target.value);
              setTrade("");
            }
          }}
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="supervisor">Supervisor</option>
          <option value="worker">Worker</option>
        </select>
      </label>
      {role === "worker" ? (
        <label className="block space-y-1.5 text-sm font-medium">
          Profession / Trade
          <select
            aria-label="Profession / Trade"
            required
            value={trade}
            onChange={(event) => {
              const value = event.target.value;
              setTrade(WORKER_TYPES.find((workerType) => workerType === value) ?? "");
            }}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">Select a trade</option>
            {WORKER_TYPES.map((workerType) => (
              <option key={workerType} value={workerType}>
                {formatWorkerTypeLabel(workerType)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <p className="text-xs text-muted-foreground">
        The profile will be pending until the person signs in with this verified email.
      </p>
      {errorMessage ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage}
        </p>
      ) : null}
      {successMessage ? (
        <p role="status" className="text-sm text-success">
          {successMessage}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {submitting ? "Saving…" : submitLabel}
        </button>
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-10 items-center justify-center rounded-md border border-input px-4 text-sm font-medium hover:bg-muted"
          >
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}
