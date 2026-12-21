"use client";

import { useClerk } from "@clerk/nextjs";
import { useState } from "react";
import { formatWorkerTypeLabel, type WorkerType } from "@/lib/worker-types";

export type SessionRoleLabel = "Admin" | "Supervisor" | "Worker";

export interface SessionIdentity {
  name: string;
  email: string;
  role: SessionRoleLabel;
  trade?: WorkerType;
}

export async function signOutToPublicEntry(
  signOut: (options: { redirectUrl: string }) => Promise<unknown>,
  role: SessionRoleLabel,
): Promise<void> {
  await signOut({ redirectUrl: role === "Admin" ? "/" : "/sign-in" });
}

export function SessionControls({
  identity,
  className = "",
}: {
  identity: SessionIdentity;
  className?: string;
}) {
  const { signOut } = useClerk();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const displayName = identity.name.trim() || identity.email;

  async function handleSignOut(): Promise<void> {
    setErrorMessage(null);
    setIsSigningOut(true);
    try {
      await signOutToPublicEntry(signOut, identity.role);
    } catch {
      setErrorMessage("Unable to log out. Please try again.");
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-3 ${className}`}>
      <div className="min-w-0 text-right">
        <p className="max-w-56 truncate text-sm font-semibold text-foreground">
          {displayName}
        </p>
        {identity.email && identity.email !== displayName ? (
          <p className="max-w-56 truncate text-xs text-muted-foreground">
            {identity.email}
          </p>
        ) : null}
        {identity.role === "Worker" ? (
          <p className="max-w-56 truncate text-xs text-muted-foreground">
            {identity.trade
              ? formatWorkerTypeLabel(identity.trade)
              : "Trade not set"}
          </p>
        ) : null}
      </div>
      <span className="rounded-full border border-border bg-muted px-2.5 py-1 text-xs font-semibold text-foreground">
        {identity.role}
      </span>
      <button
        type="button"
        disabled={isSigningOut}
        onClick={() => void handleSignOut()}
        className="inline-flex min-h-9 items-center justify-center rounded-md border border-input px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:cursor-wait disabled:opacity-50"
      >
        {isSigningOut ? "Signing out…" : "Log out"}
      </button>
      {errorMessage ? (
        <p role="alert" className="basis-full text-right text-xs text-destructive">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
