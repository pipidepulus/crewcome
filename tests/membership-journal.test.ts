import { describe, expect, it, vi } from "vitest";
import { createMembershipJournal } from "../src/lib/membership-journal";

const event = {
  id: "event_1",
  operationId: "operation_1",
  userId: "user_1",
  companyId: "company_1",
  actorId: "user_1",
  action: "registration" as const,
  phase: "attempt" as const,
  occurredAt: new Date("2026-01-01T12:00:00Z"),
};

function setup() {
  const collection = {
    insertOne: vi.fn().mockResolvedValue({ acknowledged: true }),
    findOne: vi.fn().mockResolvedValue(null),
    find: vi.fn(),
    sort: vi.fn(),
    limit: vi.fn(),
    toArray: vi.fn(),
  };
  collection.find.mockReturnValue(collection);
  collection.sort.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  collection.toArray.mockResolvedValue([]);
  return { collection, journal: createMembershipJournal(collection) };
}

describe("membership journal", () => {
  it("appends an attempt or outcome with durable acknowledgement", async () => {
    const { collection, journal } = setup();
    await journal.append(event);
    await journal.append({ ...event, id: "event_2", action: "revocation", phase: "review_required" });
    expect(collection.insertOne).toHaveBeenNthCalledWith(1, {
      _id: event.id,
      operationId: event.operationId,
      userId: event.userId,
      companyId: event.companyId,
      actorId: event.actorId,
      action: event.action,
      phase: event.phase,
      occurredAt: event.occurredAt,
    }, { writeConcern: { w: "majority", wtimeoutMS: 5000 } });
    expect(collection.insertOne).toHaveBeenNthCalledWith(2, expect.objectContaining({
      _id: "event_2",
      operationId: event.operationId,
      action: "revocation",
      phase: "review_required",
    }), { writeConcern: { w: "majority", wtimeoutMS: 5000 } });
  });

  it("rejects malformed entries before writing and surfaces storage errors", async () => {
    const { collection, journal } = setup();
    await expect(journal.append({ ...event, userId: "" })).rejects.toThrow();
    expect(collection.insertOne).not.toHaveBeenCalled();
    collection.insertOne.mockRejectedValue(new Error("Journal unavailable"));
    await expect(journal.append(event)).rejects.toThrow("Journal unavailable");
    collection.insertOne.mockResolvedValue({ acknowledged: false });
    await expect(journal.append(event)).rejects.toThrow("not acknowledged");
  });

  it("reads a specific event from the primary and rejects malformed stored data", async () => {
    const { collection, journal } = setup();
    collection.findOne.mockResolvedValue({
      _id: event.id,
      operationId: event.operationId,
      userId: event.userId,
      companyId: event.companyId,
      actorId: event.actorId,
      action: event.action,
      phase: event.phase,
      occurredAt: event.occurredAt,
    });
    await expect(journal.get(event.id)).resolves.toEqual(event);
    expect(collection.findOne).toHaveBeenCalledWith(
      { _id: event.id },
      { readConcern: { level: "linearizable" }, readPreference: "primary", maxTimeMS: 5000 },
    );
    collection.findOne.mockResolvedValue({ _id: event.id, phase: "unexpected" });
    await expect(journal.get(event.id)).rejects.toThrow();
    collection.findOne.mockResolvedValue(null);
    await expect(journal.get(event.id)).resolves.toBeNull();
  });

  it("persists and reads company and known profile for review", async () => {
    const { collection, journal } = setup();
    const review = { ...event, companyId: "company_1", profileId: "profile_1", phase: "review_required" as const };
    await journal.append(review);
    const document = collection.insertOne.mock.calls[0][0];
    expect(document).toMatchObject({ companyId: "company_1", profileId: "profile_1" });
    collection.findOne.mockResolvedValue(document);
    await expect(journal.get(event.id)).resolves.toEqual(review);
  });

  it("finds a user's evidence in bounded pages without treating IDs as chronological order", async () => {
    const { collection, journal } = setup();
    collection.toArray.mockResolvedValue([{
      _id: event.id,
      operationId: event.operationId,
      userId: event.userId,
      companyId: event.companyId,
      actorId: event.actorId,
      action: event.action,
      phase: event.phase,
      occurredAt: event.occurredAt,
    }]);
    await expect(journal.listForUser("user_1", "event_0")).resolves.toEqual([event]);
    expect(collection.find).toHaveBeenCalledWith(
      { userId: "user_1", _id: { $gt: "event_0" } },
      { readConcern: { level: "majority" }, readPreference: "primary", maxTimeMS: 5000 },
    );
    expect(collection.sort).toHaveBeenCalledWith({ _id: 1 });
    expect(collection.limit).toHaveBeenCalledWith(100);
  });

  it("requires the profile identifier for a successful registration", async () => {
    const { journal } = setup();
    await expect(journal.append({ ...event, phase: "succeeded" })).rejects.toThrow();
    await expect(journal.append({ ...event, phase: "succeeded", profileId: "profile_1" })).resolves.toBeUndefined();
  });

  it("can page through the full journal to discover users during recovery", async () => {
    const { collection, journal } = setup();
    const records = Array.from({ length: 100 }, (_, index) => ({
      _id: `event_${String(index).padStart(3, "0")}`,
      operationId: event.operationId,
      userId: event.userId,
      companyId: event.companyId,
      actorId: event.actorId,
      action: event.action,
      phase: event.phase,
      occurredAt: event.occurredAt,
    }));
    collection.toArray
      .mockResolvedValueOnce(records)
      .mockResolvedValueOnce([{ ...records[0], _id: "event_100", userId: "user_2" }]);
    const firstPage = await journal.listAll();
    const secondPage = await journal.listAll(firstPage[99].id);
    expect(firstPage).toHaveLength(100);
    expect(secondPage).toEqual([{ ...event, id: "event_100", userId: "user_2" }]);
    expect(collection.find).toHaveBeenNthCalledWith(1,
      {},
      { readConcern: { level: "majority" }, readPreference: "primary", maxTimeMS: 5000 },
    );
    expect(collection.find).toHaveBeenNthCalledWith(2,
      { _id: { $gt: "event_099" } },
      { readConcern: { level: "majority" }, readPreference: "primary", maxTimeMS: 5000 },
    );
    expect(collection.sort).toHaveBeenCalledWith({ _id: 1 });
    expect(collection.limit).toHaveBeenCalledWith(100);
  });
});
