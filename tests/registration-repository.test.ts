import { beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({
  collection: vi.fn(),
  findOne: vi.fn(),
  updateOne: vi.fn(),
}));
vi.mock("../src/lib/mongodb", () => ({
  connectDatabase: vi.fn(async () => ({ db: database })),
}));
import { registrationRepository } from "../src/lib/registration-repository";

describe("registration receipts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    database.collection.mockReturnValue(database);
    database.findOne.mockResolvedValue(null);
    database.updateOne.mockResolvedValue({ matchedCount: 1 });
  });

  it("atomically claims a previously authorized registration", async () => {
    await expect(registrationRepository.claim("user_1")).resolves.toBe("new");
    expect(database.updateOne).toHaveBeenCalledWith(
      { _id: "user_1", state: "eligible" },
      expect.objectContaining({ $set: expect.objectContaining({ state: "attempted" }) }),
      { writeConcern: { w: "majority" } },
    );
  });

  it("reopens only an attempted receipt for a safe retry", async () => {
    await expect(registrationRepository.retryAttempted("user_1")).resolves.toBe("eligible");
    expect(database.updateOne).toHaveBeenCalledWith(
      { _id: "user_1", state: "attempted" },
      { $set: { state: "eligible" }, $unset: { attemptedAt: "" } },
      { writeConcern: { w: "majority" } },
    );

    database.updateOne.mockResolvedValue({ matchedCount: 0 });
    database.findOne.mockResolvedValue({
      _id: "user_1",
      state: "completed",
      profileId: "profile_1",
    });
    await expect(registrationRepository.retryAttempted("user_1")).resolves.toBe("completed");
  });

  it("creates eligibility only when no receipt exists", async () => {
    await expect(registrationRepository.ensureEligible("user_1")).resolves.toBeUndefined();
    expect(database.updateOne).toHaveBeenCalledWith(
      { _id: "user_1" },
      { $setOnInsert: { state: "eligible", createdAt: expect.any(Date) } },
      { upsert: true, writeConcern: { w: "majority" } },
    );
  });

  it.each(["attempted", "completed", "revoked"] as const)("returns existing %s without creating a new claim", async (state) => {
    database.updateOne.mockResolvedValue({ matchedCount: 0 });
    database.findOne.mockResolvedValue({
      _id: "user_1", state, ...(state === "completed" ? { profileId: "profile_1" } : {}),
    });
    await expect(registrationRepository.claim("user_1")).resolves.toBe(state);
  });

  it("authorizes only the membership recorded in a completed receipt", async () => {
    database.findOne.mockResolvedValue({ _id: "user_1", state: "completed", profileId: "profile_1" });
    await expect(registrationRepository.allows("user_1", "profile_1")).resolves.toBe(true);
    expect(database.findOne).toHaveBeenCalledWith(
      { _id: "user_1" },
      { readConcern: { level: "linearizable" }, readPreference: "primary", maxTimeMS: 5000 },
    );
    await expect(registrationRepository.allows("user_1", "profile_2")).resolves.toBe(false);
    database.findOne.mockResolvedValue({ _id: "user_1", state: "attempted" });
    await expect(registrationRepository.allows("user_1", "profile_1")).resolves.toBe(false);
    database.findOne.mockResolvedValue({ _id: "user_1", state: "revoked" });
    await expect(registrationRepository.allows("user_1", "profile_1")).resolves.toBe(false);
    database.findOne.mockResolvedValue(null);
    await expect(registrationRepository.allows("user_1", "membership_1")).resolves.toBe(false);
  });

  it("records a durable revocation even before the first registration attempt", async () => {
    await registrationRepository.revoke("user_1");
    expect(database.updateOne).toHaveBeenCalledWith(
      { _id: "user_1" },
      expect.objectContaining({ $set: expect.objectContaining({ state: "revoked" }) }),
      { upsert: true, writeConcern: { w: "majority" } },
    );
  });

  it("does not claim an existing user without server-owned signup authorization", async () => {
    database.updateOne.mockResolvedValue({ matchedCount: 0 });
    await expect(registrationRepository.claim("user_1")).resolves.toBe("missing");
    database.findOne.mockResolvedValue({ _id: "user_1", state: "unexpected" });
    await expect(registrationRepository.claim("user_1")).rejects.toThrow();
  });

  it("records completion only for a previously attempted claim", async () => {
    await expect(registrationRepository.complete("user_1", "profile_1")).resolves.toBeUndefined();
    expect(database.updateOne).toHaveBeenCalledWith(
      { _id: "user_1", state: "attempted" },
      expect.objectContaining({ $set: expect.objectContaining({ state: "completed", profileId: "profile_1" }) }),
      { writeConcern: { w: "majority" } },
    );
    database.updateOne.mockResolvedValue({ matchedCount: 0 });
    await expect(registrationRepository.complete("user_1", "profile_1")).rejects.toThrow();
  });
});
