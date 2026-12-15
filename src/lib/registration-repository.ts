import { z } from "zod";
import { connectDatabase } from "./mongodb";

interface RegistrationReceipt {
  _id: string;
  state: "eligible" | "attempted" | "completed" | "revoked";
  createdAt: Date;
  attemptedAt?: Date;
  profileId?: string;
  completedAt?: Date;
  revokedAt?: Date;
}

const receiptSchema = z.discriminatedUnion("state", [
  z.object({ _id: z.string().min(1), state: z.literal("eligible") }),
  z.object({ _id: z.string().min(1), state: z.literal("attempted") }),
  z.object({ _id: z.string().min(1), state: z.literal("revoked") }),
  z.object({
    _id: z.string().min(1),
    state: z.literal("completed"),
    profileId: z.string().min(1),
  }),
]);

async function receipts() {
  const connection = await connectDatabase();
  if (!connection.db) throw new Error("MongoDB database is unavailable");
  return connection.db.collection<RegistrationReceipt>("registrationreceipts");
}

async function readReceipt(userId: string) {
  if (!userId) throw new Error("Registration user is required");
  const collection = await receipts();
  const value = await collection.findOne(
    { _id: userId },
    { readConcern: { level: "linearizable" }, readPreference: "primary", maxTimeMS: 5000 },
  );
  if (!value) return null;
  const record = receiptSchema.parse(value);
  if (record._id !== userId) throw new Error("Registration receipt does not match the user");
  return record;
}

export const registrationRepository = {
  async ensureEligible(userId: string): Promise<void> {
    if (!userId) throw new Error("Registration user is required");
    const collection = await receipts();
    await collection.updateOne(
      { _id: userId },
      { $setOnInsert: { state: "eligible", createdAt: new Date() } },
      { upsert: true, writeConcern: { w: "majority" } },
    );
  },
  async claim(userId: string): Promise<"new" | "attempted" | "completed" | "revoked" | "missing"> {
    if (!userId) throw new Error("Registration user is required");
    const collection = await receipts();
    const result = await collection.updateOne(
      { _id: userId, state: "eligible" },
      { $set: { state: "attempted", attemptedAt: new Date() } },
      { writeConcern: { w: "majority" } },
    );
    if (result.matchedCount === 1) return "new";
    const record = await readReceipt(userId);
    if (!record) return "missing";
    if (record.state === "eligible") throw new Error("Registration could not be claimed");
    return record.state;
  },
  async retryAttempted(userId: string): Promise<"eligible" | "completed" | "revoked"> {
    if (!userId) throw new Error("Registration user is required");
    const collection = await receipts();
    const result = await collection.updateOne(
      { _id: userId, state: "attempted" },
      { $set: { state: "eligible" }, $unset: { attemptedAt: "" } },
      { writeConcern: { w: "majority" } },
    );
    if (result.matchedCount === 1) return "eligible";

    const record = await readReceipt(userId);
    if (!record) throw new Error("Registration receipt is missing");
    if (record.state === "attempted") {
      throw new Error("Registration attempt could not be reset");
    }
    return record.state;
  },
  async complete(userId: string, profileId: string): Promise<void> {
    if (!userId || !profileId) throw new Error("Registration and profile identifiers are required");
    const collection = await receipts();
    const result = await collection.updateOne(
      { _id: userId, state: "attempted" },
      { $set: { state: "completed", profileId, completedAt: new Date() } },
      { writeConcern: { w: "majority" } },
    );
    if (result.matchedCount !== 1) throw new Error("Registration receipt could not be completed");
  },
  async allows(userId: string, profileId: string): Promise<boolean> {
    if (!userId || !profileId) throw new Error("Registration and profile identifiers are required");
    const record = await readReceipt(userId);
    return record?.state === "completed" && record.profileId === profileId;
  },
  async getReceiptState(userId: string): Promise<"eligible" | "attempted" | "completed" | "revoked" | "missing"> {
    const record = await readReceipt(userId);
    return record?.state ?? "missing";
  },
  async revoke(userId: string): Promise<void> {
    if (!userId) throw new Error("Registration user is required");
    const collection = await receipts();
    const now = new Date();
    await collection.updateOne(
      { _id: userId },
      { $set: { state: "revoked", revokedAt: now }, $setOnInsert: { createdAt: now } },
      { upsert: true, writeConcern: { w: "majority" } },
    );
  },
};
