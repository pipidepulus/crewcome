import { beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({
  collection: vi.fn(),
  find: vi.fn(),
  limit: vi.fn(),
  toArray: vi.fn(),
  findOne: vi.fn(),
}));

vi.mock("../src/lib/mongodb", () => ({
  connectDatabase: vi.fn(async () => ({ db: database })),
}));

import { projectAccessRepository } from "../src/lib/project-access-repository";

describe("MongoDB project access repository", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    database.collection.mockReturnValue(database);
    database.find.mockReturnValue(database);
    database.limit.mockReturnValue(database);
    database.toArray.mockResolvedValue([]);
    database.findOne.mockResolvedValue(null);
  });

  it("loads the company and profile for the authenticated Clerk identity", async () => {
    database.toArray
      .mockResolvedValueOnce([{ _id: "company_1", clerkOrgId: "clerk_org" }])
      .mockResolvedValueOnce([{ _id: "profile_1", companyId: "company_1", clerkUserId: "clerk_user" }]);
    await expect(projectAccessRepository.findCompany("clerk_org")).resolves.toEqual({
      id: "company_1", clerkOrgId: "clerk_org",
    });
    await expect(projectAccessRepository.findProfile("clerk_user", "company_1")).resolves.toEqual({
      id: "profile_1", companyId: "company_1", clerkUserId: "clerk_user",
    });
    expect(database.find).toHaveBeenNthCalledWith(1, { clerkOrgId: "clerk_org" }, expect.any(Object));
    expect(database.find).toHaveBeenNthCalledWith(2, { clerkUserId: "clerk_user", companyId: "company_1" }, expect.any(Object));
  });

  it("loads the project assignment by its server-stored identifier", async () => {
    database.findOne.mockResolvedValue({
      _id: "project_1", companyId: "company_1", supervisorId: "profile_1", assignedWorkerIds: ["profile_2"],
    });
    await expect(projectAccessRepository.findProject("project_1")).resolves.toEqual({
      id: "project_1", companyId: "company_1", supervisorId: "profile_1", assignedWorkerIds: ["profile_2"],
    });
    expect(database.findOne).toHaveBeenCalledWith({ _id: "project_1" }, expect.any(Object));
  });

  it("returns no record without inventing access data", async () => {
    await expect(projectAccessRepository.findCompany("clerk_org")).resolves.toBeNull();
    await expect(projectAccessRepository.findProject("project_1")).resolves.toBeNull();
    await expect(projectAccessRepository.findProfile("clerk_user", "company_1")).resolves.toBeNull();
  });

  it("rejects ambiguous company or profile records", async () => {
    database.toArray.mockResolvedValue([{ _id: "one" }, { _id: "two" }]);
    await expect(projectAccessRepository.findCompany("clerk_org")).rejects.toThrow();
    await expect(projectAccessRepository.findProfile("clerk_user", "company_1")).rejects.toThrow();
  });

  it("rejects malformed stored project assignments", async () => {
    database.findOne.mockResolvedValue({
      _id: "project_1", companyId: "company_1", supervisorId: "profile_1", assignedWorkerIds: "profile_2",
    });
    await expect(projectAccessRepository.findProject("project_1")).rejects.toThrow();
  });
});
