import mongoose, { Schema, model, type Document, type Model } from "mongoose";
import { WORKER_TYPES, type WorkerType } from "../worker-types";

export const WORK_PACKAGE_UNITS = ["CY", "SF", "ST", "LF", "EA"] as const;
export type WorkPackageUnit = (typeof WORK_PACKAGE_UNITS)[number];

export interface WorkPackageDocument extends Document {
  projectId: string;
  name: string;
  unit: WorkPackageUnit;
  plannedQuantity: number;
  targetHours: number;
  primaryWorkerType?: WorkerType;
  subZoneId?: string;
  activityWindowStart: Date;
  activityWindowEnd: Date;
  createdAt: Date;
  updatedAt: Date;
}

const workPackageSchema = new Schema<WorkPackageDocument>(
  {
    projectId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    unit: {
      type: String,
      required: true,
      enum: [...WORK_PACKAGE_UNITS],
    },
    plannedQuantity: { type: Number, required: true },
    targetHours: { type: Number, required: true },
    primaryWorkerType: { type: String, enum: WORKER_TYPES },
    subZoneId: { type: String },
    activityWindowStart: { type: Date, required: true },
    activityWindowEnd: { type: Date, required: true },
  },
  { timestamps: true }
);

export const WorkPackage: Model<WorkPackageDocument> =
  (mongoose.models as Record<string, Model<WorkPackageDocument>>)[
    "WorkPackage"
  ] ||
  model<WorkPackageDocument>("WorkPackage", workPackageSchema);
