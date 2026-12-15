import mongoose, { Schema, model, type Document, type Model } from "mongoose";
import { WORKER_TYPES, type WorkerType } from "../worker-types";

export type CompanyRole = "admin" | "supervisor" | "worker";

export interface UserProfileDocument extends Document {
  clerkUserId?: string;
  role: CompanyRole;
  companyId: string;
  name?: string;
  email?: string;
  isActive: boolean;
  trade?: WorkerType;
  workerType?: WorkerType;
}

const userProfileSchema = new Schema<UserProfileDocument>(
  {
    clerkUserId: { type: String },
    role: {
      type: String,
      required: true,
      enum: ["admin", "supervisor", "worker"],
    },
    companyId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    isActive: { type: Boolean, required: true, default: true },
    trade: {
      type: String,
      enum: WORKER_TYPES,
      required: function (this: UserProfileDocument) {
        return this.role === "worker";
      },
    },
    workerType: { type: String, enum: WORKER_TYPES },
  },
  { timestamps: true, autoIndex: false }
);

userProfileSchema.index(
  { clerkUserId: 1 },
  {
    unique: true,
    partialFilterExpression: { clerkUserId: { $type: "string" } },
    name: "clerkUserId_unique_string",
  },
);
userProfileSchema.index(
  { companyId: 1, email: 1 },
  {
    unique: true,
    partialFilterExpression: { email: { $type: "string" } },
    name: "company_email_unique",
  },
);

export const UserProfile: Model<UserProfileDocument> =
  (mongoose.models as Record<string, Model<UserProfileDocument>>)["UserProfile"] ||
  model<UserProfileDocument>("UserProfile", userProfileSchema);

let profileIndexesReady: Promise<void> | null = null;

async function migrateUserProfileIndexes(): Promise<void> {
  const collection = UserProfile.collection;
  await collection.createIndex({ companyId: 1 }, { name: "companyId_1" });

  const indexes = await collection.indexes();
  for (const index of indexes) {
    const isLegacyClerkUserIndex =
      index.unique === true &&
      !index.partialFilterExpression &&
      Object.keys(index.key).length === 1 &&
      index.key.clerkUserId === 1;
    if (!isLegacyClerkUserIndex || !index.name) continue;

    try {
      await collection.dropIndex(index.name);
    } catch (cause) {
      const currentIndexes = await collection.indexes();
      if (currentIndexes.some((currentIndex) => currentIndex.name === index.name)) {
        throw cause;
      }
    }
  }

  await collection.createIndex(
    { clerkUserId: 1 },
    {
      unique: true,
      partialFilterExpression: { clerkUserId: { $type: "string" } },
      name: "clerkUserId_unique_string",
    },
  );
  await collection.createIndex(
    { companyId: 1, email: 1 },
    {
      unique: true,
      partialFilterExpression: { email: { $type: "string" } },
      name: "company_email_unique",
    },
  );
}

export async function ensureUserProfileIndexes(): Promise<void> {
  if (!profileIndexesReady) {
    profileIndexesReady = migrateUserProfileIndexes();
  }

  try {
    await profileIndexesReady;
  } catch (cause) {
    profileIndexesReady = null;
    throw cause;
  }
}
