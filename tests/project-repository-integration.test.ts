import { beforeEach, expect, it, vi } from "vitest";

const services = vi.hoisted(() => ({
  auth: vi.fn(),
  membershipList: vi.fn(),
  company: vi.fn(),
  project: vi.fn(),
  profile: vi.fn(),
  receipt: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: services.auth,
  clerkClient: vi.fn(async () => ({
    organizations: { getOrganizationMembershipList: services.membershipList },
  })),
}));
vi.mock("../src/lib/mongodb", () => ({
  connectDatabase: vi.fn(async () => ({
    db: {
      collection: (name: string) => {
        if (name === "companies") {
          return { find: () => ({ limit: () => ({ toArray: services.company }) }) };
        }
        if (name === "projects") return { findOne: services.project };
        if (name === "registrationreceipts") return { findOne: services.receipt };
        if (name === "userprofiles") {
          return { find: () => ({ limit: () => ({ toArray: services.profile }) }) };
        }
        throw new Error("Unexpected collection");
      },
    },
  })),
}));

import { requireProjectAccess } from "../src/lib/project-auth";
import { projectAccessRepository } from "../src/lib/project-access-repository";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CLERK_ORGANIZATION_ID", "clerk_org");
  services.auth.mockResolvedValue({ userId: "clerk_user" });
  services.membershipList.mockResolvedValue({
    data: [{
      id: "membership_1",
      role: "org:supervisor",
      organization: { id: "clerk_org" },
      publicUserData: { userId: "clerk_user" },
    }],
  });
  services.company.mockResolvedValue([{ _id: "company_1", clerkOrgId: "clerk_org" }]);
  services.receipt.mockResolvedValue({
    _id: "clerk_user", state: "completed", membershipId: "membership_1",
  });
  services.project.mockResolvedValue({
    _id: "project_1", companyId: "company_1", supervisorId: "profile_1", assignedWorkerIds: [],
  });
  services.profile.mockResolvedValue([{
    _id: "profile_1", companyId: "company_1", clerkUserId: "clerk_user",
  }]);
});

it("combines current Clerk membership with the server-stored project assignment", async () => {
  await expect(requireProjectAccess("project_1", ["supervisor"], projectAccessRepository)).resolves.toMatchObject({
    userId: "clerk_user", role: "supervisor", projectId: "project_1",
  });
  services.project.mockResolvedValue({
    _id: "project_1", companyId: "company_1", supervisorId: "other", assignedWorkerIds: [],
  });
  await expect(requireProjectAccess("project_1", ["supervisor"], projectAccessRepository)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
});
