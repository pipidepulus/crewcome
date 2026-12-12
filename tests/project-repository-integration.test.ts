import { beforeEach, expect, it, vi } from "vitest";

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
    assignedWorkerIds: [],
  });
  repository.findProfile.mockResolvedValue({
    id: "profile_1",
    companyId: "company_1",
    clerkUserId: "clerk_user",
  });
});

it("combines current Clerk session with the server-stored project assignment", async () => {
  await expect(requireProjectAccess("project_1", ["supervisor"], repository)).resolves.toMatchObject({
    userId: "clerk_user", role: "supervisor", projectId: "project_1",
  });
  repository.findProject.mockResolvedValue({
    id: "project_1", companyId: "company_1", supervisorId: "other", assignedWorkerIds: [],
  });
  await expect(requireProjectAccess("project_1", ["supervisor"], repository)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
});
