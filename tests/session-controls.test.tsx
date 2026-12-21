import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const clerk = vi.hoisted(() => ({ signOut: vi.fn() }));
vi.mock("@clerk/nextjs", () => ({
  useClerk: () => ({ signOut: clerk.signOut }),
}));

import {
  SessionControls,
  signOutToPublicEntry,
} from "../src/components/auth/session-controls";

describe("session controls", () => {
  it("shows account identity, role, worker trade, and logout action", () => {
    const markup = renderToStaticMarkup(
      <SessionControls
        identity={{
          name: "Riley Worker",
          email: "riley@example.com",
          role: "Worker",
          trade: "general_laborer",
        }}
      />,
    );

    expect(markup).toContain("Riley Worker");
    expect(markup).toContain("riley@example.com");
    expect(markup).toContain("Worker");
    expect(markup).toContain("General Laborer");
    expect(markup).toContain("Log out");
  });

  it.each([
    ["Admin", "/"],
    ["Supervisor", "/sign-in"],
    ["Worker", "/sign-in"],
  ] as const)("signs out %s to its public entry page", async (role, redirectUrl) => {
    const signOut = vi.fn().mockResolvedValue(undefined);

    await signOutToPublicEntry(signOut, role);

    expect(signOut).toHaveBeenCalledWith({ redirectUrl });
  });
});
