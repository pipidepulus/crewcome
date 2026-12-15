import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireCompanyRole: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  AuthorizationError: class AuthorizationError extends Error {
    constructor(
      public readonly code: "UNAUTHENTICATED" | "FORBIDDEN" | "UNAVAILABLE",
      message: string,
    ) {
      super(message);
    }
  },
  requireCompanyRole: mocks.requireCompanyRole,
}));

import { GET } from "../src/app/access/route";
import { AuthorizationError } from "../src/lib/auth";

describe("role-based access routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["admin", "/admin"],
    ["supervisor", "/field"],
    ["worker", "/field"],
  ] as const)("routes %s to %s", async (role, destination) => {
    mocks.requireCompanyRole.mockResolvedValue({ role });

    const response = await GET();

    expect(response.status).toBe(307);
    expect(response.headers.get("Location")).toBe(destination);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("sends an authenticated user without a profile to registration completion", async () => {
    mocks.requireCompanyRole.mockRejectedValue(
      new AuthorizationError("FORBIDDEN", "User profile is required"),
    );

    const response = await GET();

    expect(response.status).toBe(307);
    expect(response.headers.get("Location")).toBe("/sign-up?complete=1");
  });
});
