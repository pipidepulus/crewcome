import mongoose, { Schema, model, type Document, type Model } from "mongoose";
import {
  WORK_PACKAGE_UNITS,
  type WorkPackageUnit,
} from "./work-package";
import type { GpsFlag, GpsStatus } from "../geo-validation";

export type ProductionGeofenceStatus = GpsStatus;
export type ProductionGeofenceFlag = GpsFlag;
export type SupervisorValidationStatus = "pending" | "validated" | "rejected";

export interface ProductionReportGps {
  lat: number;
  lng: number;
  accuracyMeters: number;
  deviceCapturedAt: Date;
  serverReceivedAt: Date;
  syncedOffline?: boolean;
}

export interface ProductionReportDocument extends Document {
  projectId: string;
  workPackageId: string;
  submittedByUserId: string;
  workDate: string;
  completedQuantity: number;
  unit: WorkPackageUnit;
  gps: ProductionReportGps;
  geofenceStatus: ProductionGeofenceStatus;
  geofenceFlags: ProductionGeofenceFlag[];
  matchedZoneId?: string;
  clientSubmissionId?: string;
  photoId?: string;
  photoUrl?: string;
  notes?: string;
  aiAssisted?: {
    model: "gpt-6-luna";
    originalPromptText: string;
    confidence: number;
  };
  supervisorValidation: {
    status: SupervisorValidationStatus;
    bySupervisorId?: string;
    validatedAt?: Date;
    adjustedQuantity?: number;
  };
  createdAt: Date;
  updatedAt: Date;
}

const gpsSchema = new Schema<ProductionReportGps>(
  {
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 },
    accuracyMeters: { type: Number, required: true, min: 0 },
    deviceCapturedAt: { type: Date, required: true },
    serverReceivedAt: { type: Date, required: true },
    syncedOffline: { type: Boolean },
  },
  { _id: false },
);

const aiAssistedSchema = new Schema(
  {
    model: { type: String, required: true, enum: ["gpt-6-luna"] },
    originalPromptText: { type: String, required: true },
    confidence: { type: Number, required: true, min: 0, max: 1 },
  },
  { _id: false },
);

const supervisorValidationSchema = new Schema(
  {
    status: {
      type: String,
      required: true,
      enum: ["pending", "validated", "rejected"],
      default: "pending",
    },
    bySupervisorId: { type: String },
    validatedAt: { type: Date },
    adjustedQuantity: { type: Number, min: 0 },
  },
  { _id: false },
);

const productionReportSchema = new Schema<ProductionReportDocument>(
  {
    projectId: { type: String, required: true, index: true },
    workPackageId: { type: String, required: true, index: true },
    submittedByUserId: { type: String, required: true, index: true },
    workDate: { type: String, required: true, index: true },
    completedQuantity: { type: Number, required: true, min: 0 },
    unit: {
      type: String,
      required: true,
      enum: [...WORK_PACKAGE_UNITS],
    },
    gps: { type: gpsSchema, required: true },
    geofenceStatus: {
      type: String,
      required: true,
      enum: ["VERIFIED_IN_ZONE", "LOW_GPS_ACCURACY", "OUTSIDE_PERIMETER"],
    },
    geofenceFlags: {
      type: [String],
      required: true,
      enum: ["LOW_GPS_ACCURACY", "OUTSIDE_PERIMETER"],
      default: [],
    },
    matchedZoneId: { type: String },
    clientSubmissionId: { type: String },
    photoId: { type: String, match: /^[a-f\d]{24}$/i },
    photoUrl: { type: String },
    notes: { type: String },
    aiAssisted: { type: aiAssistedSchema },
    supervisorValidation: {
      type: supervisorValidationSchema,
      required: true,
      default: () => ({ status: "pending" }),
    },
  },
  { timestamps: true, collection: "production_reports" },
);

productionReportSchema.index({ projectId: 1, workDate: -1, _id: -1 });
productionReportSchema.index({
  projectId: 1,
  submittedByUserId: 1,
  workDate: -1,
  _id: -1,
});
productionReportSchema.index(
  { projectId: 1, submittedByUserId: 1, clientSubmissionId: 1 },
  {
    unique: true,
    partialFilterExpression: { clientSubmissionId: { $type: "string" } },
  },
);

export const ProductionReport: Model<ProductionReportDocument> =
  (mongoose.models as Record<string, Model<ProductionReportDocument>>)[
    "ProductionReport"
  ] ||
  model<ProductionReportDocument>("ProductionReport", productionReportSchema);
