import { beforeEach, describe, expect, it, vi } from "vitest";

const authorization = vi.hoisted(() => ({ requireCompanyRole: vi.fn() }));
vi.mock("../src/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/auth")>();
  return { ...actual, requireCompanyRole: authorization.requireCompanyRole };
});

import { requireProjectAccess } from "../src/lib/project-auth";

const repository = {
  findCompany: vi.fn(),
  findProject: vi.fn(),
  findProfile: vi.fn(),
};

describe("project authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authorization.requireCompanyRole.mockResolvedValue({
      userId: "clerk_user",
      companyId: "company_1",
      role: "supervisor",
    });
    repository.findCompany.mockResolvedValue({ id: "company_1" });
    repository.findProject.mockResolvedValue({
      id: "project_1",
      companyId: "company_1",
      supervisorId: "profile_1",
      assignedWorkerIds: ["profile_2"],
      status: "active",
    });
    repository.findProfile.mockResolvedValue({
      id: "profile_1",
      companyId: "company_1",
      clerkUserId: "clerk_user",
    });
  });

  it("allows only the project's assigned supervisor", async () => {
    await expect(requireProjectAccess("project_1", ["supervisor"], repository)).resolves.toMatchObject({
      role: "supervisor",
    });
    expect(authorization.requireCompanyRole).toHaveBeenCalledWith(["supervisor"]);
    repository.findProfile.mockResolvedValue({
      id: "other",
      companyId: "company_1",
      clerkUserId: "clerk_user",
    });
    await expect(requireProjectAccess("project_1", ["supervisor"], repository)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("requires a worker assignment", async () => {
    authorization.requireCompanyRole.mockResolvedValue({
      userId: "clerk_user", companyId: "company_1", role: "worker",
    });
    repository.findProfile.mockResolvedValue({
      id: "profile_2", companyId: "company_1", clerkUserId: "clerk_user",
    });
    await expect(requireProjectAccess("project_1", ["worker"], repository)).resolves.toMatchObject({ role: "worker" });
    repository.findProfile.mockResolvedValue({
      id: "other", companyId: "company_1", clerkUserId: "clerk_user",
    });
    await expect(requireProjectAccess("project_1", ["worker"], repository)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("allows an admin to access a company project without a profile assignment", async () => {
    authorization.requireCompanyRole.mockResolvedValue({
      userId: "clerk_user", companyId: "company_1", role: "admin",
    });
    await expect(requireProjectAccess("project_1", ["admin"], repository)).resolves.toMatchObject({ role: "admin" });
    expect(repository.findProfile).not.toHaveBeenCalled();
  });

  it.each(["supervisor", "worker"] as const)(
    "denies an assigned %s access to an archived project",
    async (role) => {
      const profileId = role === "supervisor" ? "profile_1" : "profile_2";
      authorization.requireCompanyRole.mockResolvedValue({
        userId: "clerk_user",
        companyId: "company_1",
        role,
      });
      repository.findProject.mockResolvedValue({
        id: "project_1",
        companyId: "company_1",
        supervisorId: "profile_1",
        assignedWorkerIds: ["profile_2"],
        status: "archived",
      });
      repository.findProfile.mockResolvedValue({
        id: profileId,
        companyId: "company_1",
        clerkUserId: "clerk_user",
      });

      await expect(
        requireProjectAccess("project_1", [role], repository),
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: "Archived projects are not available in the Field workspace.",
      });
    },
  );

  it("allows an admin to access an archived project for historical review", async () => {
    authorization.requireCompanyRole.mockResolvedValue({
      userId: "clerk_user",
      companyId: "company_1",
      role: "admin",
    });
    repository.findProject.mockResolvedValue({
      id: "project_1",
      companyId: "company_1",
      supervisorId: "profile_1",
      assignedWorkerIds: ["profile_2"],
      status: "archived",
    });

    await expect(
      requireProjectAccess("project_1", ["admin"], repository),
    ).resolves.toMatchObject({
      role: "admin",
      projectId: "project_1",
    });
    expect(repository.findProfile).not.toHaveBeenCalled();
  });

  it.each([
    ["company", "findCompany", { id: "other_company" }],
    ["project", "findProject", { id: "other_project", companyId: "company_1", supervisorId: "profile_1", assignedWorkerIds: [] }],
    ["project company", "findProject", { id: "project_1", companyId: "other_company", supervisorId: "profile_1", assignedWorkerIds: [] }],
    ["profile user", "findProfile", { id: "profile_1", companyId: "company_1", clerkUserId: "other_user" }],
    ["profile company", "findProfile", { id: "profile_1", companyId: "other_company", clerkUserId: "clerk_user" }],
  ] as const)("rejects a mismatched %s", async (_label, method, result) => {
    repository[method].mockResolvedValue(result);
    await expect(requireProjectAccess("project_1", ["supervisor"], repository)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it.each(["findCompany", "findProject", "findProfile"] as const)(
    "denies access when %s returns no record",
    async (method) => {
      repository[method].mockResolvedValue(null);
      await expect(requireProjectAccess("project_1", ["supervisor"], repository)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    },
  );

  it("denies an admin access to a project in another company", async () => {
    authorization.requireCompanyRole.mockResolvedValue({
      userId: "clerk_user", companyId: "company_1", role: "admin",
    });
    repository.findProject.mockResolvedValue({
      id: "project_1", companyId: "other_company", supervisorId: "profile_1", assignedWorkerIds: [],
    });
    await expect(requireProjectAccess("project_1", ["admin"], repository)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("surfaces repository failures without granting access", async () => {
    repository.findProject.mockRejectedValue(new Error("Database unavailable"));
    await expect(requireProjectAccess("project_1", ["supervisor"], repository)).rejects.toMatchObject({
      code: "UNAVAILABLE",
      cause: expect.any(Error),
    });
  });
});
