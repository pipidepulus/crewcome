import mongoose, { Schema, model, type Document, type Model } from "mongoose";
import { WORKER_TYPES, type WorkerType } from "../worker-types";

export const WORK_PACKAGE_UNITS = ["CY", "SF", "ST", "LF", "EA"] as const;
export type WorkPackageUnit = (typeof WORK_PACKAGE_UNITS)[number];

export interface WorkPackageLaborAssignment {
  workerId: string;
  workDate: string;
  plannedHours: number;
}

export interface WorkPackageDocument extends Document {
  projectId: string;
  name: string;
  unit: WorkPackageUnit;
  plannedQuantity: number;
  targetHours: number;
  primaryWorkerType?: WorkerType;
  subZoneId?: string;
  laborSchedule: WorkPackageLaborAssignment[];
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
    laborSchedule: {
      type: [
        new Schema<WorkPackageLaborAssignment>(
          {
            workerId: { type: String, required: true },
            workDate: {
              type: String,
              required: true,
              match: /^\d{4}-\d{2}-\d{2}$/,
            },
            plannedHours: {
              type: Number,
              required: true,
              min: 0.01,
              max: 24,
            },
          },
          { _id: false },
        ),
      ],
      required: true,
      default: [],
    },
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
