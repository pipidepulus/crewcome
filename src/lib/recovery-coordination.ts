import { z } from "zod";
import type { mongo } from "mongoose";

const blockSchema = z.object({
  actorId: z.string().min(1),
  reason: z.string().min(1),
  blockedAt: z.date(),
}).strict();
const gateDocumentSchema = blockSchema.extend({
  _id: z.literal("global"),
  claimId: z.literal("global"),
  state: z.literal("blocked"),
}).passthrough();
const generationSchema = z.object({
  id: z.string().min(1),
  actorId: z.string().min(1),
  reservedAt: z.date(),
}).strict();
const pendingFields = z.object({
  userId: z.string().min(1),
  organizationId: z.string().min(1),
  actorId: z.string().min(1),
  action: z.enum(["registration", "revocation"]),
  recordedAt: z.date(),
}).strict();
const pendingSchema = pendingFields.extend({ id: z.string().min(1) });
const pendingDocumentSchema = pendingFields.extend({
  _id: z.string().min(1),
  claimId: z.string().min(1),
});

type Block = z.infer<typeof blockSchema>;
type Generation = z.infer<typeof generationSchema>;
type PendingOperation = z.infer<typeof pendingSchema>;
export type RecoveryGateDocument = z.infer<typeof gateDocumentSchema>;
export type RecoveryGenerationDocument = Omit<Generation, "id"> & { _id: string; claimId: string };
export type PendingOperationDocument = z.infer<typeof pendingDocumentSchema>;

type WriteOptions = { writeConcern: { w: "majority"; wtimeoutMS: number } };
type LinearReadOptions = {
  readConcern: { level: "linearizable" };
  readPreference: "primary";
  maxTimeMS: number;
};
type PageReadOptions = {
  readConcern: { level: "majority" };
  readPreference: "primary";
  maxTimeMS: number;
};
const writeOptions: WriteOptions = { writeConcern: { w: "majority", wtimeoutMS: 5000 } };
const linearReadOptions: LinearReadOptions = {
  readConcern: { level: "linearizable" }, readPreference: "primary", maxTimeMS: 5000,
};
const pageReadOptions: PageReadOptions = {
  readConcern: { level: "majority" }, readPreference: "primary", maxTimeMS: 5000,
};

interface GateCollection {
  updateOne(
    filter: { _id: "global"; claimId: "global" },
    update: { $set: Block & { state: "blocked" }; $setOnInsert: { claimId: "global" } },
    options: WriteOptions & { upsert: true },
  ): Promise<{ acknowledged: boolean }>;
  findOne(
    filter: { _id: "global"; claimId: "global" }, options: LinearReadOptions,
  ): Promise<RecoveryGateDocument | null>;
}

interface GenerationCollection {
  insertOne(document: RecoveryGenerationDocument, options: WriteOptions): Promise<{ acknowledged: boolean }>;
}

interface PendingCollection {
  insertOne(document: PendingOperationDocument, options: WriteOptions): Promise<{ acknowledged: boolean }>;
  findOne(
    filter: { _id: string; claimId: string }, options: LinearReadOptions,
  ): Promise<PendingOperationDocument | null>;
  find(
    filter: {
      $or?: [{ _id: { $not: { $type: "string" } } }, { _id: { $gt: string } }];
    },
    options: PageReadOptions,
  ): {
    sort(sort: { _id: 1 }): {
      limit(limit: number): { toArray(): Promise<PendingOperationDocument[]> };
    };
  };
}

function parsePending(value: PendingOperationDocument): PendingOperation {
  const { _id, claimId, ...fields } = pendingDocumentSchema.parse(value);
  if (_id !== claimId) throw new Error("Pending operation identity does not match");
  return { id: _id, ...fields };
}

function createRecoveryOperatorStore(
  gate: GateCollection,
  generations: GenerationCollection,
) {
  return {
    async blockAccess(value: Block): Promise<void> {
      const block = blockSchema.parse(value);
      const result = await gate.updateOne(
        { _id: "global", claimId: "global" },
        { $set: { state: "blocked", ...block }, $setOnInsert: { claimId: "global" } },
        { upsert: true, ...writeOptions },
      );
      if (!result.acknowledged) throw new Error("Recovery gate write was not acknowledged");
    },
    async readBlockedAccess(): Promise<Block> {
      const value = await gate.findOne({ _id: "global", claimId: "global" }, linearReadOptions);
      if (!value) throw new Error("Recovery gate is missing");
      const block = gateDocumentSchema.parse(value);
      return { actorId: block.actorId, reason: block.reason, blockedAt: block.blockedAt };
    },
    async reserveGeneration(value: Generation): Promise<void> {
      const { id, ...fields } = generationSchema.parse(value);
      const result = await generations.insertOne({ _id: id, claimId: id, ...fields }, writeOptions);
      if (!result.acknowledged) throw new Error("Recovery generation write was not acknowledged");
    },
  };
}

function createPendingOperationsStore(operations: PendingCollection) {
  return {
    async record(value: PendingOperation): Promise<void> {
      const { id, ...fields } = pendingSchema.parse(value);
      const result = await operations.insertOne({ _id: id, claimId: id, ...fields }, writeOptions);
      if (!result.acknowledged) throw new Error("Pending operation write was not acknowledged");
    },
    async get(id: string): Promise<PendingOperation | null> {
      const operationId = z.string().min(1).parse(id);
      const value = await operations.findOne({ _id: operationId, claimId: operationId }, linearReadOptions);
      if (!value) return null;
      const operation = parsePending(value);
      if (operation.id !== operationId) throw new Error("Pending operation does not match the identifier");
      return operation;
    },
    async list(afterId?: string): Promise<PendingOperation[]> {
      const cursor = afterId === undefined ? undefined : z.string().min(1).parse(afterId);
      const records = await operations.find(
        cursor === undefined ? {} : {
          $or: [{ _id: { $not: { $type: "string" } } }, { _id: { $gt: cursor } }],
        },
        pageReadOptions,
      ).sort({ _id: 1 }).limit(100).toArray();
      return records.map(parsePending);
    },
  };
}

export async function initializeRecoveryCoordination(db: mongo.Db) {
  const options = {
    validator: {
      $and: [
        { $jsonSchema: { required: ["_id", "claimId"], properties: {
          _id: { bsonType: "string", minLength: 1 },
          claimId: { bsonType: "string", minLength: 1 },
        } } },
        { $expr: { $eq: ["$_id", "$claimId"] } },
      ],
    },
    validationLevel: "strict",
    validationAction: "error",
    collation: { locale: "simple" },
    ...writeOptions,
  };
  const gate = await db.createCollection<RecoveryGateDocument>("recoveryGate", options);
  if (await gate.findOne({}, pageReadOptions)) throw new Error("Recovery gate collection is not empty");
  await gate.createIndex({ claimId: 1 }, {
    unique: true, collation: { locale: "simple" }, ...writeOptions,
  });
  const generations = await db.createCollection<RecoveryGenerationDocument>("recoveryGenerations", options);
  if (await generations.findOne({}, pageReadOptions)) throw new Error("Recovery generation collection is not empty");
  await generations.createIndex({ claimId: 1 }, {
    unique: true, collation: { locale: "simple" }, ...writeOptions,
  });
  const operations = await db.createCollection<PendingOperationDocument>("recoveryPendingOperations", options);
  if (await operations.findOne({}, pageReadOptions)) throw new Error("Pending operation collection is not empty");
  await operations.createIndex({ claimId: 1 }, {
    unique: true, collation: { locale: "simple" }, ...writeOptions,
  });
  return {
    operator: createRecoveryOperatorStore(gate, generations),
    pending: createPendingOperationsStore(operations),
  };
}
