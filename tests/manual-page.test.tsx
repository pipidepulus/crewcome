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
    "admits a verified %s and selects their role guide",
    async (role) => {
      authorization.requireCompanyRole.mockResolvedValue({ role });
      const markup = renderToStaticMarkup(await ManualPage());
      const activeGuideIds = {
        admin: "office-admin",
        supervisor: "jobsite-supervisor",
        worker: "field-worker",
      } as const;
      const activeTab = markup.match(/<button[^>]*aria-selected="true"[^>]*>/g);

      expect(authorization.requireCompanyRole).toHaveBeenCalledWith([
        "admin",
        "supervisor",
        "worker",
      ]);
      expect(markup).toContain('role="tablist"');
      expect(markup.match(/role="tab"/g)).toHaveLength(5);
      expect(markup).toContain('role="tabpanel"');
      expect(activeTab).toHaveLength(1);
      expect(activeTab?.[0]).toContain(`id="manual-tab-${activeGuideIds[role]}"`);
      for (const title of [
        "Office Admin Guide",
        "Jobsite Supervisor Guide",
        "Field Worker Guide",
        "Warehouse Demo Walkthrough",
        "GPS &amp; Troubleshooting FAQ",
      ]) {
        expect(markup).toContain(title);
      }
      expect(markup).toContain("<main");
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

  it("explains current role boundaries, GPS handling, offline limits, and demo status", async () => {
    authorization.requireCompanyRole.mockResolvedValue({ role: "worker" });
    const markup = renderToStaticMarkup(await ManualPage());

    expect(markup).not.toContain("Planned:");
    expect(markup).not.toContain("not available yet");
    expect(markup).toContain(
      "Worker production reports are reviewed in the Supervisor workspace",
    );
    expect(markup).toContain(
      "Actual production quantities are not available in Admin reports yet",
    );
    expect(markup).toContain("cannot approve or allocate their own hours");
    expect(markup).toContain("Approved hours = allocated hours + unallocated hours");
    expect(markup).toContain("Supervisor attendance punches are not available");
    expect(markup).toContain("Location is captured only when a punch or report is submitted");
    expect(markup).toContain("both flags are retained");
    expect(markup).toContain("Low-accuracy or outside-perimeter submissions are flagged, not blocked");
    expect(markup).toContain("Browser storage can evict pending submissions");
    expect(markup).toContain("40,000 SF");
    expect(markup).toContain("synthetic");
    expect(markup).toContain("does not place orders or manage inventory");
  });
});
