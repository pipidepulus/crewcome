"use client";

import { useState } from "react";
import {
  CrewMemberForm,
  parseCrewProfile,
  readCrewApiError,
  type CrewProfile,
  type CrewRole,
} from "@/components/admin/crew-member-form";
import { WORKER_TYPES, formatWorkerTypeLabel, type WorkerType } from "@/lib/worker-types";

function CrewMemberRow({
  profile,
  onUpdated,
}: {
  profile: CrewProfile;
  onUpdated: (profile: CrewProfile) => void;
}) {
  const [role, setRole] = useState<Exclude<CrewRole, "admin">>(
    profile.role === "worker" ? "worker" : "supervisor",
  );
  const [trade, setTrade] = useState<WorkerType | undefined>(
    profile.trade ?? profile.workerType,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [invitationMessage, setInvitationMessage] = useState<string | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [inviting, setInviting] = useState(false);

  async function updateProfile(update: {
    role?: Exclude<CrewRole, "admin">;
    trade?: WorkerType;
    isActive?: boolean;
  }) {
    setErrorMessage(null);
    setSaving(true);
    try {
      const response = await fetch(
        `/api/admin/crew/${encodeURIComponent(profile.id)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(update),
        },
      );
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(
          readCrewApiError(payload) ?? "Unable to update the crew profile.",
        );
      }
      const updated = parseCrewProfile(payload);
      if (!updated) {
        throw new Error("The crew profile was updated but its details were invalid.");
      }
      onUpdated(updated);
      setRole(updated.role === "worker" ? "worker" : "supervisor");
      setTrade(updated.trade ?? updated.workerType);
    } catch (cause) {
      setErrorMessage(
        cause instanceof Error
          ? cause.message
          : "Unable to update the crew profile. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function sendInvitation() {
    setErrorMessage(null);
    setInvitationMessage(null);
    setInviting(true);
    try {
      const response = await fetch(
        `/api/admin/crew/${encodeURIComponent(profile.id)}/invitation`,
        { method: "POST" },
      );
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(
          readCrewApiError(payload) ?? "Unable to send the invitation email.",
        );
      }
      setInvitationMessage(`Invitation email sent to ${profile.email}.`);
    } catch (cause) {
      setErrorMessage(
        cause instanceof Error
          ? cause.message
          : "Unable to send the invitation email. Please try again.",
      );
    } finally {
      setInviting(false);
    }
  }

  if (profile.role === "admin") {
    return (
      <tr className="border-t border-border">
        <td className="px-3 py-3 font-medium">{profile.name}</td>
        <td className="px-3 py-3 text-muted-foreground">{profile.email}</td>
        <td className="px-3 py-3">Admin</td>
        <td className="px-3 py-3">—</td>
        <td className="px-3 py-3">
          {profile.isActive
            ? profile.hasPwaLogin
              ? "Active"
              : "Pending PWA login"
            : "Inactive"}
        </td>
        <td className="px-3 py-3 text-muted-foreground">—</td>
      </tr>
    );
  }

  const status = !profile.isActive
    ? "Inactive"
    : profile.hasPwaLogin
      ? "Active"
      : "Pending PWA login";

  return (
    <tr className="border-t border-border align-top">
      <td className="px-3 py-3 font-medium">{profile.name}</td>
      <td className="px-3 py-3 text-muted-foreground">{profile.email}</td>
      <td className="px-3 py-3">
        <select
          aria-label={`Role for ${profile.name}`}
          value={role}
          onChange={(event) => {
            if (event.target.value === "supervisor" || event.target.value === "worker") {
              setRole(event.target.value);
              if (event.target.value === "supervisor") setTrade(undefined);
            }
          }}
          className="h-9 rounded-md border border-input bg-background px-2 text-sm"
        >
          <option value="supervisor">Supervisor</option>
          <option value="worker">Worker</option>
        </select>
      </td>
      <td className="px-3 py-3">
        {role === "worker" ? (
          <select
            aria-label={`Trade for ${profile.name}`}
            value={trade ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              setTrade(WORKER_TYPES.find((workerType) => workerType === value));
            }}
            className="h-9 min-w-40 rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="">Select a trade</option>
            {WORKER_TYPES.map((workerType) => (
              <option key={workerType} value={workerType}>
                {formatWorkerTypeLabel(workerType)}
              </option>
            ))}
          </select>
        ) : (
          "—"
        )}
      </td>
      <td className="px-3 py-3">{status}</td>
      <td className="space-y-2 px-3 py-3">
        <button
          type="button"
          disabled={saving || inviting}
          onClick={() => {
            if (role === "worker" && !trade) {
              setErrorMessage("Select a trade before assigning the worker role.");
              return;
            }
            void updateProfile({
              role,
              ...(role === "worker" && trade ? { trade } : {}),
            });
          }}
          className="block min-h-9 rounded-md border border-input px-3 text-xs font-semibold hover:bg-muted disabled:opacity-50"
        >
          Save changes
        </button>
        <button
          type="button"
          disabled={saving || inviting}
          onClick={() => updateProfile({ isActive: !profile.isActive })}
          className="block min-h-9 rounded-md border border-input px-3 text-xs font-semibold hover:bg-muted disabled:opacity-50"
        >
          {profile.isActive ? "Deactivate" : "Reactivate"}
        </button>
        {profile.isActive && !profile.hasPwaLogin ? (
          <button
            type="button"
            disabled={saving || inviting}
            onClick={() => void sendInvitation()}
            className="block min-h-9 rounded-md border border-input px-3 text-xs font-semibold hover:bg-muted disabled:opacity-50"
          >
            {inviting ? "Sending…" : "Send invitation"}
          </button>
        ) : null}
        {errorMessage ? (
          <p role="alert" className="max-w-48 text-xs text-destructive">
            {errorMessage}
          </p>
        ) : null}
        {invitationMessage ? (
          <p role="status" className="max-w-48 text-xs text-success">
            {invitationMessage}
          </p>
        ) : null}
      </td>
    </tr>
  );
}

export function CrewManager({
  initialMembers,
}: {
  initialMembers: CrewProfile[];
}) {
  const [members, setMembers] = useState(initialMembers);

  function handleCreated(profile: CrewProfile): void {
    setMembers((current) => [
      profile,
      ...current.filter(({ id }) => id !== profile.id),
    ]);
  }

  function handleUpdated(profile: CrewProfile): void {
    setMembers((current) =>
      current.map((member) => (member.id === profile.id ? profile : member)),
    );
  }

  return (
    <div className="space-y-8">
      <section className="rounded-lg border border-border bg-card p-5 shadow-sm">
        <h2 className="mb-4 text-lg font-semibold">Add a crew profile</h2>
        <CrewMemberForm onCreated={handleCreated} />
      </section>
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Company members</h2>
          <p className="text-sm text-muted-foreground">
            An invitation is emailed when a profile is created. Pending profiles can be sent another invitation.
          </p>
        </div>
        <div className="overflow-x-auto rounded-lg border border-border bg-card shadow-sm">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="bg-muted/50 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-3">Name</th>
                <th scope="col" className="px-3 py-3">Email</th>
                <th scope="col" className="px-3 py-3">Role</th>
                <th scope="col" className="px-3 py-3">Profession / Trade</th>
                <th scope="col" className="px-3 py-3">Status</th>
                <th scope="col" className="px-3 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {members.map((profile) => (
                <CrewMemberRow
                  key={profile.id}
                  profile={profile}
                  onUpdated={handleUpdated}
                />
              ))}
            </tbody>
          </table>
          {members.length === 0 ? (
            <p className="px-3 py-6 text-sm text-muted-foreground">
              No company members have been added yet.
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
