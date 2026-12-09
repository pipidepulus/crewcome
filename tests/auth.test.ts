import { beforeEach, describe, expect, it, vi } from "vitest";

const clerk = vi.hoisted(() => ({
  auth: vi.fn(),
  membershipList: vi.fn(),
  membershipAllowed: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: clerk.auth,
  clerkClient: vi.fn(async () => ({
    organizations: { getOrganizationMembershipList: clerk.membershipList },
  })),
}));
vi.mock("../src/lib/registration-repository", () => ({
  registrationRepository: { allows: clerk.membershipAllowed },
}));

import { AuthorizationError, requireCompanyRole } from "../src/lib/auth";

describe("company authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("CLERK_ORGANIZATION_ID", "org_company");
    clerk.auth.mockResolvedValue({ userId: "user_1" });
    clerk.membershipAllowed.mockResolvedValue(true);
    clerk.membershipList.mockResolvedValue({
      data: [
        {
          id: "membership_1",
          role: "org:admin",
          organization: { id: "org_company" },
          publicUserData: { userId: "user_1" },
        },
      ],
      totalCount: 1,
    });
  });

  it("uses the current Clerk membership instead of the session role", async () => {
    clerk.auth.mockResolvedValue({
      userId: "user_1",
      orgRole: "org:worker",
    });

    await expect(requireCompanyRole(["admin"])).resolves.toEqual({
      userId: "user_1",
      organizationId: "org_company",
      role: "admin",
    });
    expect(clerk.membershipList).toHaveBeenCalledWith({
      organizationId: "org_company",
      userId: ["user_1"],
      limit: 1,
    });
  });

  it("allows existing members when receipt storage is unavailable while registration is disabled", async () => {
    clerk.membershipAllowed.mockRejectedValue(new Error("Database unavailable"));
    await expect(requireCompanyRole(["admin"])).resolves.toMatchObject({ role: "admin" });
    expect(clerk.membershipAllowed).not.toHaveBeenCalled();
  });

  it("denies unauthenticated users without querying membership", async () => {
    clerk.auth.mockResolvedValue({ userId: null });
    await expect(requireCompanyRole(["admin"])).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
    expect(clerk.membershipList).not.toHaveBeenCalled();
  });

  it.each([
    ["org:supervisor", "supervisor"],
    ["org:worker", "worker"],
  ] as const)("recognizes %s as %s", async (clerkRole, role) => {
    clerk.membershipList.mockResolvedValue({
      data: [
        {
          id: "membership_1",
          role: clerkRole,
          organization: { id: "org_company" },
          publicUserData: { userId: "user_1" },
        },
      ],
      totalCount: 1,
    });
    await expect(requireCompanyRole([role])).resolves.toMatchObject({ role });
  });

  it.each([
    ["no membership", []],
    [
      "wrong organization",
      [{ role: "org:admin", organization: { id: "org_other" }, publicUserData: { userId: "user_1" } }],
    ],
    [
      "wrong user",
      [{ role: "org:admin", organization: { id: "org_company" }, publicUserData: { userId: "user_other" } }],
    ],
    [
      "unknown role",
      [{ role: "org:member", organization: { id: "org_company" }, publicUserData: { userId: "user_1" } }],
    ],
    [
      "disallowed role",
      [{ role: "org:worker", organization: { id: "org_company" }, publicUserData: { userId: "user_1" } }],
    ],
  ])("denies %s", async (_description, data) => {
    clerk.membershipList.mockResolvedValue({ data, totalCount: data.length });
    await expect(requireCompanyRole(["admin"])).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("surfaces lookup failure without granting access", async () => {
    clerk.membershipList.mockRejectedValue(new Error("Clerk unavailable"));
    await expect(requireCompanyRole(["admin"])).rejects.toMatchObject({
      code: "UNAVAILABLE",
      cause: expect.any(Error),
    });
  });

  it.each([
    ["missing organization", [{ role: "org:admin" }]],
    ["null entry", [null]],
  ])("surfaces malformed membership data (%s) without granting access", async (_label, data) => {
    clerk.membershipList.mockResolvedValue({ data });
    await expect(requireCompanyRole(["admin"])).rejects.toMatchObject({
      code: "UNAVAILABLE",
    });
  });

  it("surfaces session verification failure without querying membership", async () => {
    clerk.auth.mockRejectedValue(new Error("Session unavailable"));
    await expect(requireCompanyRole(["admin"])).rejects.toMatchObject({
      code: "UNAVAILABLE",
      cause: expect.any(Error),
    });
    expect(clerk.membershipList).not.toHaveBeenCalled();
  });

  it("fails closed when the company organization is not configured", async () => {
    vi.stubEnv("CLERK_ORGANIZATION_ID", "");
    await expect(requireCompanyRole(["admin"])).rejects.toBeInstanceOf(
      AuthorizationError,
    );
    expect(clerk.membershipList).not.toHaveBeenCalled();
  });
});
