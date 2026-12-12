import { beforeEach, expect, it, vi } from "vitest";
import { AuthorizationError } from "../src/lib/auth";

const authorization = vi.hoisted(() => ({ requireCompanyRole: vi.fn() }));
vi.mock("../src/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/auth")>();
  return { ...actual, requireCompanyRole: authorization.requireCompanyRole };
});

import { requireProjectAccess } from "../src/lib/project-auth";

beforeEach(() => {
  vi.clearAllMocks();
  authorization.requireCompanyRole.mockImplementation((allowedRoles) => {
    const role = "worker";
    if (!allowedRoles.includes(role)) {
      throw new AuthorizationError("FORBIDDEN", "Company role is not authorized");
    }
    return Promise.resolve({ userId: "clerk_user", companyId: "company_1", role });
  });
});

it("denies project access when user role is not authorized, before reading assignments", async () => {
  const repository = {
    findCompany: vi.fn(),
    findProject: vi.fn(),
    findProfile: vi.fn(),
  };
  await expect(requireProjectAccess("project_1", ["admin"], repository)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  expect(repository.findCompany).not.toHaveBeenCalled();
});

it("denies project access when session is unavailable", async () => {
  authorization.requireCompanyRole.mockRejectedValue(new AuthorizationError("UNAUTHENTICATED", "Sign in to continue"));
  const repository = {
    findCompany: vi.fn(),
    findProject: vi.fn(),
    findProfile: vi.fn(),
  };
  await expect(requireProjectAccess("project_1", ["worker"], repository)).rejects.toMatchObject({
    code: "UNAUTHENTICATED",
  });
  expect(repository.findCompany).not.toHaveBeenCalled();
});
