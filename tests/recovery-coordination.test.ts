import { describe, expect, it, vi } from "vitest";
import { mongo } from "mongoose";
import {
  initializeRecoveryCoordination,
  type PendingOperationDocument,
  type RecoveryGateDocument,
  type RecoveryGenerationDocument,
} from "../src/lib/recovery-coordination";

const now = new Date("2026-01-01T12:00:00Z");
const block = { actorId: "operator_1", reason: "Recovery", blockedAt: now };
const generation = { id: "generation_1", actorId: "operator_1", reservedAt: now };
const pending = {
  id: "operation_1",
  userId: "user_1",
  organizationId: "org_1",
  actorId: "actor_1",
  action: "registration" as const,
  recordedAt: now,
};

async function setup() {
  const client = new mongo.MongoClient("mongodb://127.0.0.1:27017");
  const db = client.db("coordination_test");
  const gate = db.collection<RecoveryGateDocument>("recoveryGate");
  const generations = db.collection<RecoveryGenerationDocument>("recoveryGenerations");
  const operations = db.collection<PendingOperationDocument>("recoveryPendingOperations");
  const createIndex = vi.fn().mockResolvedValue("claimId_1");
  const existing = vi.fn().mockResolvedValue(null);
  for (const collection of [gate, generations, operations]) {
    vi.spyOn(collection, "createIndex").mockImplementation(createIndex);
    vi.spyOn(collection, "findOne").mockImplementation(existing);
  }
  const createCollection = vi.spyOn(db, "createCollection").mockImplementation(async (name) => {
    const collection = name === "recoveryGate" ? gate : name === "recoveryGenerations" ? generations : operations;
    return collection as unknown as mongo.Collection;
  });
  const gateUpdate = vi.spyOn(gate, "updateOne").mockResolvedValue({
    acknowledged: true, matchedCount: 0, modifiedCount: 0, upsertedCount: 0, upsertedId: null,
  });
  const gateFind = vi.mocked(gate.findOne);
  const generationInsert = vi.spyOn(generations, "insertOne").mockResolvedValue({
    acknowledged: true, insertedId: generation.id,
  });
  const pendingInsert = vi.spyOn(operations, "insertOne").mockResolvedValue({
    acknowledged: true, insertedId: pending.id,
  });
  const pendingFind = vi.mocked(operations.findOne);
  const cursor = operations.find();
  const sort = vi.spyOn(cursor, "sort").mockReturnValue(cursor);
  const limit = vi.spyOn(cursor, "limit").mockReturnValue(cursor);
  const toArray = vi.spyOn(cursor, "toArray").mockResolvedValue([]);
  const find = vi.spyOn(operations, "find").mockReturnValue(cursor);
  const stores = await initializeRecoveryCoordination(db);
  return {
    ...stores, db, createCollection, createIndex, gateUpdate, gateFind, generationInsert,
    pendingInsert, pendingFind, find, sort, limit, toArray,
  };
}

describe("recovery coordination database provisioning", () => {
  it("creates each collection with server-side identity validation and a unique index", async () => {
    const { createCollection, createIndex } = await setup();
    expect(createCollection.mock.calls.map(([name]) => name)).toEqual([
      "recoveryGate", "recoveryGenerations", "recoveryPendingOperations",
    ]);
    for (const [, options] of createCollection.mock.calls) {
      expect(options).toMatchObject({
        validationLevel: "strict",
        validationAction: "error",
        collation: { locale: "simple" },
        writeConcern: { w: "majority", wtimeoutMS: 5000 },
        validator: {
          $and: [
            { $jsonSchema: { required: ["_id", "claimId"], properties: {
              _id: { bsonType: "string", minLength: 1 },
              claimId: { bsonType: "string", minLength: 1 },
            } } },
            { $expr: { $eq: ["$_id", "$claimId"] } },
          ],
        },
      });
    }
    expect(createIndex).toHaveBeenCalledTimes(3);
    expect(createIndex).toHaveBeenCalledWith(
      { claimId: 1 }, {
        unique: true, collation: { locale: "simple" },
        writeConcern: { w: "majority", wtimeoutMS: 5000 },
      },
    );
  });

  it("does not return usable stores if a collection or index cannot be created", async () => {
    const client = new mongo.MongoClient("mongodb://127.0.0.1:27017");
    const db = client.db("coordination_test");
    const create = vi.spyOn(db, "createCollection").mockRejectedValueOnce(new Error("NamespaceExists"));
    await expect(initializeRecoveryCoordination(db)).rejects.toThrow("NamespaceExists");
    const collection = db.collection("recoveryGate");
    vi.spyOn(collection, "findOne").mockResolvedValue(null);
    vi.spyOn(collection, "createIndex").mockRejectedValueOnce(new Error("Index creation failed"));
    create.mockResolvedValueOnce(collection);
    await expect(initializeRecoveryCoordination(db)).rejects.toThrow("Index creation failed");
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("rejects a pre-existing nonempty collection even when MongoDB accepts create", async () => {
    const client = new mongo.MongoClient("mongodb://127.0.0.1:27017");
    const db = client.db("coordination_test");
    const collection = db.collection("recoveryGate");
    vi.spyOn(collection, "findOne").mockResolvedValueOnce({ _id: new mongo.ObjectId() });
    const createIndex = vi.spyOn(collection, "createIndex").mockResolvedValue("claimId_1");
    vi.spyOn(db, "createCollection").mockResolvedValueOnce(collection)
      .mockRejectedValueOnce(new Error("Unexpected further creation"));
    await expect(initializeRecoveryCoordination(db)).rejects.toThrow("not empty");
    expect(createIndex).not.toHaveBeenCalled();
  });
});

describe("isolated recovery coordination primitives", () => {
  it("blocks the operator gate with majority acknowledgement and reads it linearly", async () => {
    const { operator, gateUpdate, gateFind } = await setup();
    await operator.blockAccess(block);
    expect(gateUpdate).toHaveBeenCalledWith(
      { _id: "global", claimId: "global" },
      { $set: { state: "blocked", ...block }, $setOnInsert: { claimId: "global" } },
      { upsert: true, writeConcern: { w: "majority", wtimeoutMS: 5000 } },
    );
    gateFind.mockResolvedValue({ _id: "global", claimId: "global", state: "blocked", ...block, extra: true });
    await expect(operator.readBlockedAccess()).resolves.toEqual(block);
    expect(gateFind).toHaveBeenCalledWith(
      { _id: "global", claimId: "global" },
      { readConcern: { level: "linearizable" }, readPreference: "primary", maxTimeMS: 5000 },
    );
  });

  it("fails closed when the gate is missing, malformed, or unavailable", async () => {
    const { operator, gateFind } = await setup();
    gateFind.mockResolvedValueOnce(null).mockResolvedValueOnce({
      _id: "global", claimId: "global", state: "open", ...block,
    });
    await expect(operator.readBlockedAccess()).rejects.toThrow();
    await expect(operator.readBlockedAccess()).rejects.toThrow();
    gateFind.mockRejectedValueOnce(new Error("Gate unavailable"));
    await expect(operator.readBlockedAccess()).rejects.toThrow("Gate unavailable");
  });

  it("reserves each generation without overwriting existing history", async () => {
    const { operator, generationInsert } = await setup();
    await operator.reserveGeneration(generation);
    expect(generationInsert).toHaveBeenCalledWith(
      { _id: generation.id, claimId: generation.id, actorId: generation.actorId, reservedAt: now },
      { writeConcern: { w: "majority", wtimeoutMS: 5000 } },
    );
    generationInsert.mockRejectedValueOnce(new Error("Duplicate generation"));
    await expect(operator.reserveGeneration(generation)).rejects.toThrow("Duplicate generation");
  });

  it("persists pending operations separately and reads them by ID", async () => {
    const { pending: store, pendingInsert, pendingFind } = await setup();
    await store.record(pending);
    const { id, ...fields } = pending;
    expect(pendingInsert).toHaveBeenCalledWith(
      { _id: id, claimId: id, ...fields },
      { writeConcern: { w: "majority", wtimeoutMS: 5000 } },
    );
    pendingFind.mockResolvedValue({ _id: id, claimId: id, ...fields });
    await expect(store.get(id)).resolves.toEqual(pending);
  });

  it("surfaces ambiguous storage failures and unacknowledged writes without retrying", async () => {
    const { operator, pending: store, gateUpdate, generationInsert, pendingInsert } = await setup();
    gateUpdate.mockResolvedValueOnce({
      acknowledged: false, matchedCount: 0, modifiedCount: 0, upsertedCount: 0, upsertedId: null,
    });
    await expect(operator.blockAccess(block)).rejects.toThrow("not acknowledged");
    generationInsert.mockRejectedValueOnce(new Error("Write timed out"));
    await expect(operator.reserveGeneration(generation)).rejects.toThrow("Write timed out");
    generationInsert.mockResolvedValueOnce({ acknowledged: false, insertedId: generation.id });
    await expect(operator.reserveGeneration(generation)).rejects.toThrow("not acknowledged");
    pendingInsert.mockRejectedValueOnce(new Error("Write timed out"));
    await expect(store.record(pending)).rejects.toThrow("Write timed out");
    expect(pendingInsert).toHaveBeenCalledTimes(1);
    pendingInsert.mockResolvedValueOnce({ acknowledged: false, insertedId: pending.id });
    await expect(store.record(pending)).rejects.toThrow("not acknowledged");
  });

  it("validates identifiers and rejects mismatched records", async () => {
    const { pending: store, pendingInsert, pendingFind } = await setup();
    await expect(store.record({ ...pending, id: "" })).rejects.toThrow();
    expect(pendingInsert).not.toHaveBeenCalled();
    const { id, ...fields } = pending;
    pendingFind.mockResolvedValueOnce({ _id: "another_operation", claimId: "another_operation", ...fields });
    await expect(store.get(id)).rejects.toThrow();
    pendingFind.mockResolvedValueOnce({ _id: id, claimId: "another_operation", ...fields });
    await expect(store.get(id)).rejects.toThrow("identity does not match");
  });

  it("lists bounded pages without claiming they represent a drained journal", async () => {
    const { pending: store, find, sort, limit, toArray } = await setup();
    const { id, ...fields } = pending;
    toArray.mockResolvedValue([{ _id: id, claimId: id, ...fields }]);
    await expect(store.list("operation_0")).resolves.toEqual([pending]);
    expect(find).toHaveBeenCalledWith(
      { $or: [{ _id: { $not: { $type: "string" } } }, { _id: { $gt: "operation_0" } }] },
      { readConcern: { level: "majority" }, readPreference: "primary", maxTimeMS: 5000 },
    );
    expect(sort).toHaveBeenCalledWith({ _id: 1 });
    expect(limit).toHaveBeenCalledWith(100);
  });

  it("rejects malformed IDs returned after a string cursor", async () => {
    const { pending: store, toArray } = await setup();
    const { id, ...fields } = pending;
    // @ts-expect-error Simulate invalid BSON from storage.
    toArray.mockResolvedValue([{ _id: 42, claimId: id, ...fields }]);
    await expect(store.list(id)).rejects.toThrow();
  });
});
