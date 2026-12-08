import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authorization = vi.hoisted(() => ({ requireCompanyRole: vi.fn() }));

vi.mock("../src/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/auth")>();
  return { ...actual, requireCompanyRole: authorization.requireCompanyRole };
});

import { AuthorizationError } from "../src/lib/auth";
import { GET } from "../src/app/access/route";
import AdminPage from "../src/app/admin/page";
import SupervisorPage from "../src/app/supervisor/page";
import FieldPage from "../src/app/field/page";

describe("role-based entry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["admin", "/admin"],
    ["supervisor", "/supervisor"],
    ["worker", "/field"],
  ] as const)("routes a verified %s to %s", async (role, destination) => {
    authorization.requireCompanyRole.mockResolvedValue({
      userId: "user_1",
      organizationId: "org_company",
      role,
    });

    const response = await GET();
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(destination);
    expect(authorization.requireCompanyRole).toHaveBeenCalledWith([
      "admin",
      "supervisor",
      "worker",
    ]);
  });

  it.each([
    ["UNAUTHENTICATED", 401],
    ["FORBIDDEN", 403],
    ["UNAVAILABLE", 503],
  ] as const)("surfaces %s without redirecting", async (code, status) => {
    authorization.requireCompanyRole.mockRejectedValue(
      new AuthorizationError(code, "Authorization failed"),
    );
    const response = await GET();
    expect(response.status).toBe(status);
    expect(response.headers.get("location")).toBeNull();
    expect(await response.text()).toContain("Authorization failed");
  });

  it("propagates unexpected errors", async () => {
    authorization.requireCompanyRole.mockRejectedValue(new Error("Unexpected"));
    await expect(GET()).rejects.toThrow("Unexpected");
  });

  it.each([
    ["admin", AdminPage],
    ["supervisor", SupervisorPage],
    ["worker", FieldPage],
  ] as const)("checks the %s role before showing its workspace", async (role, Page) => {
    authorization.requireCompanyRole.mockResolvedValue({
      userId: "user_1",
      organizationId: "org_company",
      role,
    });
    expect(renderToStaticMarkup(await Page())).toContain("workspace is being prepared");
    expect(authorization.requireCompanyRole).toHaveBeenCalledWith([role]);

    authorization.requireCompanyRole.mockRejectedValue(
      new AuthorizationError("FORBIDDEN", "Company role is not authorized"),
    );
    await expect(Page()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
