import { beforeEach, describe, expect, it, vi } from "vitest";

const clerk = vi.hoisted(() => ({
  auth: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: clerk.auth,
}));

import { AuthorizationError, requireCompanyRole } from "../src/lib/auth";

import type { CompanyRole } from "../src/lib/auth";

function makeFindUserProfile(profile: {
  id: string;
  companyId: string;
  clerkUserId: string;
  role: string;
  isActive?: boolean;
  name?: string;
  email?: string;
} | null) {
  return vi.fn(async (_clerkUserId: string) => profile as {
    id: string;
    companyId: string;
    clerkUserId: string;
    role: CompanyRole;
    isActive?: boolean;
    name?: string;
    email?: string;
  } | null);
}

describe("company authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clerk.auth.mockResolvedValue({ userId: "user_1" });
  });

  it("returns the user role and company from MongoDB user profile", async () => {
    const findUserProfile = makeFindUserProfile({
      id: "profile_1",
      companyId: "company_1",
      clerkUserId: "user_1",
      role: "admin",
      name: "Riley Admin",
      email: "riley@example.com",
    });
    await expect(requireCompanyRole(["admin"], findUserProfile)).resolves.toEqual({
      userId: "user_1",
      companyId: "company_1",
      role: "admin",
      name: "Riley Admin",
      email: "riley@example.com",
    });
    expect(findUserProfile).toHaveBeenCalledWith("user_1");
  });

  it("denies unauthenticated users without querying profile", async () => {
    clerk.auth.mockResolvedValue({ userId: null });
    const findUserProfile = vi.fn();
    await expect(requireCompanyRole(["admin"], findUserProfile)).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
    expect(findUserProfile).not.toHaveBeenCalled();
  });

  it.each([
    ["supervisor", "supervisor"],
    ["worker", "worker"],
  ] as const)("recognizes %s role", async (_label, role) => {
    const findUserProfile = makeFindUserProfile({
      id: "profile_1",
      companyId: "company_1",
      clerkUserId: "user_1",
      role,
    });
    await expect(requireCompanyRole([role], findUserProfile)).resolves.toMatchObject({ role });
  });

  it.each([
    ["no profile", null],
    ["disallowed role", { id: "profile_1", companyId: "company_1", clerkUserId: "user_1", role: "worker" }],
    ["inactive profile", { id: "profile_1", companyId: "company_1", clerkUserId: "user_1", role: "admin", isActive: false }],
  ])("denies %s", async (_label, profile) => {
    const findUserProfile = makeFindUserProfile(profile);
    await expect(requireCompanyRole(["admin"], findUserProfile)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("surfaces profile lookup failure without granting access", async () => {
    const findUserProfile = vi.fn(async () => { throw new Error("Database unavailable"); });
    await expect(requireCompanyRole(["admin"], findUserProfile)).rejects.toMatchObject({
      code: "UNAVAILABLE",
      cause: expect.any(Error),
    });
  });

  it("surfaces session verification failure without querying profile", async () => {
    clerk.auth.mockRejectedValue(new Error("Session unavailable"));
    const findUserProfile = vi.fn();
    await expect(requireCompanyRole(["admin"], findUserProfile)).rejects.toMatchObject({
      code: "UNAVAILABLE",
      cause: expect.any(Error),
    });
    expect(findUserProfile).not.toHaveBeenCalled();
  });
});
