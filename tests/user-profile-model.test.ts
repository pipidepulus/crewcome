import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ensureUserProfileIndexes,
  UserProfile,
} from "../src/lib/models/user-profile";

describe("user profile schema", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("allows a pending supervisor profile without a Clerk user ID", async () => {
    const profile = new UserProfile({
      role: "supervisor",
      companyId: "company_1",
      name: "Casey Supervisor",
      email: "CASEY@example.com",
    });

    await profile.validate();
    expect(profile.email).toBe("casey@example.com");
  });

  it("requires a catalog trade for workers", async () => {
    const invalidProfile = new UserProfile({
      role: "worker",
      companyId: "company_1",
      name: "Riley Worker",
      email: "riley@example.com",
    });
    const legacyTypeOnlyProfile = new UserProfile({
      role: "worker",
      companyId: "company_1",
      name: "Riley Worker",
      email: "riley@example.com",
      workerType: "general_laborer",
    });
    const validProfile = new UserProfile({
      role: "worker",
      companyId: "company_1",
      name: "Riley Worker",
      email: "riley@example.com",
      trade: "general_laborer",
      workerType: "general_laborer",
    });

    await expect(invalidProfile.validate()).rejects.toMatchObject({
      errors: { trade: expect.anything() },
    });
    await expect(legacyTypeOnlyProfile.validate()).rejects.toMatchObject({
      errors: { trade: expect.anything() },
    });
    await validProfile.validate();
  });

  it("uses partial unique indexes for linked Clerk IDs and company email", () => {
    const indexes = UserProfile.schema.indexes();

    expect(indexes).toContainEqual([
      { clerkUserId: 1 },
      expect.objectContaining({
        unique: true,
        partialFilterExpression: { clerkUserId: { $type: "string" } },
      }),
    ]);
    expect(indexes).toContainEqual([
      { companyId: 1, email: 1 },
      expect.objectContaining({
        unique: true,
        partialFilterExpression: { email: { $type: "string" } },
      }),
    ]);
  });

  it("replaces the legacy unique Clerk-ID index with the optional-ID index", async () => {
    const collection = UserProfile.collection;
    const indexList = [
      { name: "_id_", key: { _id: 1 }, v: 2 },
      { name: "companyId_1", key: { companyId: 1 }, v: 2 },
      {
        name: "clerkUserId_1",
        key: { clerkUserId: 1 },
        unique: true,
        v: 2,
      },
    ] as Awaited<ReturnType<typeof collection.indexes>>;
    const indexes = vi.spyOn(collection, "indexes").mockResolvedValue(indexList);
    const createIndex = vi.spyOn(collection, "createIndex").mockResolvedValue("created");
    const dropIndex = vi.spyOn(collection, "dropIndex").mockResolvedValue({
      ok: 1,
      nIndexesWas: 3,
      msg: "nonExistentIndexes",
    });

    await ensureUserProfileIndexes();

    expect(indexes).toHaveBeenCalledOnce();
    expect(dropIndex).toHaveBeenCalledWith("clerkUserId_1");
    expect(createIndex).toHaveBeenCalledWith(
      { clerkUserId: 1 },
      expect.objectContaining({
        unique: true,
        partialFilterExpression: { clerkUserId: { $type: "string" } },
      }),
    );
    expect(createIndex).toHaveBeenCalledWith(
      { companyId: 1, email: 1 },
      expect.objectContaining({
        unique: true,
        partialFilterExpression: { email: { $type: "string" } },
      }),
    );
  });
});
