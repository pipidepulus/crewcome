import mongoose, { Schema, model, type Document, type Model } from "mongoose";
import { WORKER_TYPES, type WorkerType } from "../worker-types";

export type CompanyRole = "admin" | "supervisor" | "worker";

export interface UserProfileDocument extends Document {
  clerkUserId: string;
  role: CompanyRole;
  companyId: string;
  workerType?: WorkerType;
}

const userProfileSchema = new Schema<UserProfileDocument>(
  {
    clerkUserId: { type: String, required: true, unique: true, index: true },
    role: {
      type: String,
      required: true,
      enum: ["admin", "supervisor", "worker"],
    },
    companyId: { type: String, required: true, index: true },
    workerType: { type: String, enum: WORKER_TYPES },
  },
  { timestamps: true }
);

userProfileSchema.index({ clerkUserId: 1 }, { unique: true });

export const UserProfile: Model<UserProfileDocument> =
  (mongoose.models as Record<string, Model<UserProfileDocument>>)["UserProfile"] ||
  model<UserProfileDocument>("UserProfile", userProfileSchema);
