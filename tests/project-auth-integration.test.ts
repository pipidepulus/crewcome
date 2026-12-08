import { beforeEach, expect, it, vi } from "vitest";

const clerk = vi.hoisted(() => ({ auth: vi.fn(), membershipList: vi.fn() }));
vi.mock("@clerk/nextjs/server", () => ({
  auth: clerk.auth,
  clerkClient: vi.fn(async () => ({
    organizations: { getOrganizationMembershipList: clerk.membershipList },
  })),
}));

import { requireProjectAccess } from "../src/lib/project-auth";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CLERK_ORGANIZATION_ID", "clerk_org");
  clerk.auth.mockResolvedValue({ userId: "clerk_user" });
});

it("denies project access when Clerk membership is absent, before reading assignments", async () => {
  clerk.membershipList.mockResolvedValue({ data: [] });
  const repository = {
    findCompany: vi.fn(),
    findProject: vi.fn(),
    findProfile: vi.fn(),
  };
  await expect(requireProjectAccess("project_1", ["worker"], repository)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  expect(repository.findCompany).not.toHaveBeenCalled();
});
