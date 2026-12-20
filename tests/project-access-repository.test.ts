import { beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";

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

const companyId = "0123456789abcdef01234567";
const companyObjectId = new Types.ObjectId(companyId);
const profileObjectId = new Types.ObjectId("abcdefabcdefabcdefabcdef");

describe("MongoDB project access repository", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    database.collection.mockReturnValue(database);
    database.find.mockReturnValue(database);
    database.limit.mockReturnValue(database);
    database.toArray.mockReset().mockResolvedValue([]);
    database.findOne.mockResolvedValue(null);
  });

  it("loads the company by its server-stored identifier", async () => {
    database.toArray
      .mockResolvedValueOnce([{ _id: companyObjectId }])
      .mockResolvedValueOnce([
        { _id: profileObjectId, companyId, clerkUserId: "clerk_user" },
      ]);
    await expect(projectAccessRepository.findCompany(companyId)).resolves.toEqual({
      id: companyId,
    });
    await expect(projectAccessRepository.findProfile("clerk_user", companyId)).resolves.toEqual({
      id: profileObjectId.toString(),
      companyId,
      clerkUserId: "clerk_user",
    });
    expect(database.find).toHaveBeenNthCalledWith(
      1,
      { _id: companyObjectId },
      expect.any(Object),
    );
    expect(database.find).toHaveBeenNthCalledWith(
      2,
      { clerkUserId: "clerk_user", companyId },
      expect.any(Object),
    );
  });

  it("loads the project assignment by its server-stored identifier", async () => {
    database.findOne.mockResolvedValue({
      _id: "project_1",
      companyId: "company_1",
      supervisorId: "profile_1",
      assignedWorkerIds: ["profile_2"],
      status: "active",
    });
    await expect(projectAccessRepository.findProject("project_1")).resolves.toEqual({
      id: "project_1",
      companyId: "company_1",
      supervisorId: "profile_1",
      assignedWorkerIds: ["profile_2"],
      status: "active",
    });
    expect(database.findOne).toHaveBeenCalledWith(
      { _id: "project_1" },
      {
        projection: expect.objectContaining({
          status: 1,
        }),
      },
    );
  });

  it("returns no record without inventing access data", async () => {
    await expect(projectAccessRepository.findCompany(companyId)).resolves.toBeNull();
    await expect(projectAccessRepository.findProject("project_1")).resolves.toBeNull();
    await expect(projectAccessRepository.findProfile("clerk_user", companyId)).resolves.toBeNull();
  });

  it("rejects ambiguous company or profile records", async () => {
    database.toArray.mockResolvedValue([{ _id: "one" }, { _id: "two" }]);
    await expect(projectAccessRepository.findCompany(companyId)).rejects.toThrow();
    await expect(projectAccessRepository.findProfile("clerk_user", companyId)).rejects.toThrow();
  });

  it("rejects malformed stored project assignments", async () => {
    database.findOne.mockResolvedValue({
      _id: "project_1", companyId: "company_1", supervisorId: "profile_1", assignedWorkerIds: "profile_2",
    });
    await expect(projectAccessRepository.findProject("project_1")).rejects.toThrow();
  });
});
