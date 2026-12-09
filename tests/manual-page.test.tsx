import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authorization = vi.hoisted(() => ({
  requireCompanyRole: vi.fn(),
  AuthorizationError: class AuthorizationError extends Error {
    constructor(public readonly code: string, message: string) { super(message); }
  },
}));

vi.mock("../src/lib/auth", () => ({
  requireCompanyRole: authorization.requireCompanyRole,
  AuthorizationError: authorization.AuthorizationError,
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); },
}));

import ManualPage from "../src/app/manual/page";

describe("in-app manual", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it.each(["admin", "supervisor", "worker"] as const)(
    "admits a verified %s and renders the interactive guide",
    async (role) => {
      authorization.requireCompanyRole.mockResolvedValue({ role });
      const markup = renderToStaticMarkup(await ManualPage());

      expect(authorization.requireCompanyRole).toHaveBeenCalledWith([
        "admin",
        "supervisor",
        "worker",
      ]);
      for (const title of [
        "Office Admin Guide",
        "Jobsite Supervisor Guide",
        "Field Worker Guide",
        "Warehouse Demo Walkthrough",
        "GPS &amp; Troubleshooting FAQ",
      ]) {
        expect(markup).toContain(title);
      }
      expect(markup.match(/<details/g)).toHaveLength(5);
      expect(markup.match(/<summary/g)).toHaveLength(5);
      expect(markup).toContain("<main");
      expect(markup).toContain("Planned");
    },
  );

  it("directs signed-out visitors to sign in", async () => {
    authorization.requireCompanyRole.mockRejectedValue(
      new authorization.AuthorizationError("UNAUTHENTICATED", "Sign in to continue"),
    );
    await expect(ManualPage()).rejects.toThrow("REDIRECT /sign-in");
  });

  it.each(["FORBIDDEN", "UNAVAILABLE"])(
    "does not render when membership verification fails: %s",
    async (code) => {
      authorization.requireCompanyRole.mockRejectedValue(new authorization.AuthorizationError(code, code));
      await expect(ManualPage()).rejects.toThrow(code);
    },
  );

  it("explains role boundaries, review rules, and the demo without implying availability", async () => {
    authorization.requireCompanyRole.mockResolvedValue({ role: "worker" });
    const markup = renderToStaticMarkup(await ManualPage());

    expect(markup).toContain("not available yet");
    expect(markup).toContain("cannot approve or allocate their own hours");
    expect(markup).toContain("Approved hours = allocated hours + unallocated hours");
    expect(markup).toContain("both flags");
    expect(markup).toContain("not proof that work was completed");
    expect(markup).toContain("40,000 SF");
    expect(markup).toContain("synthetic");
    expect(markup).toContain("not place orders");
  });
});
