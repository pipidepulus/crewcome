import mongoose, { Schema, model, type Document, type Model } from "mongoose";
import { WORKER_TYPES, type WorkerType } from "../worker-types";

export type ProjectStatus = "planning" | "active" | "completed" | "archived";

export interface ProjectPolygon {
  type: "Polygon";
  coordinates: number[][][];
}

export interface ProjectDocument extends Document<string> {
  _id: string;
  companyId: string;
  name: string;
  code: string;
  address?: string;
  status: ProjectStatus;
  statusBeforeArchive?: Exclude<ProjectStatus, "archived">;
  isDemoSeed: boolean;
  usZipCode: string;
  usStateCode: string;
  timeZone: string;
  timeZoneHistory: Array<{
    timeZone: string;
    effectiveAt: Date;
    confirmedByAdminId: string;
  }>;
  supervisorId: string;
  assignedWorkerIds: string[];
  geofence: ProjectPolygon;
  gpsAccuracyThresholdMeters: number;
  maxDailyHoursPerWorker?: number;
  workPackageScheduleRevision?: number;
  subZones: Array<{
    zoneId: string;
    name: string;
    geometry: ProjectPolygon;
  }>;
  laborRatesUsd: Partial<Record<WorkerType, number>>;
  laborRateHistory: Array<{
    workerType: WorkerType;
    rateUsd: number;
    effectiveAt: Date;
    confirmedByAdminId: string;
  }>;
  createdByAdminId: string;
  createdAt: Date;
  updatedAt: Date;
}

const workerTypeSet = new Set<string>(WORKER_TYPES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isPosition(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    value.every((coordinate) => Number.isFinite(coordinate))
  );
}

function isLinearRing(value: unknown): value is number[][] {
  if (!Array.isArray(value) || value.length < 4 || !value.every(isPosition)) {
    return false;
  }

  const firstPosition = value[0];
  const lastPosition = value[value.length - 1];
  return (
    firstPosition[0] === lastPosition[0] &&
    firstPosition[1] === lastPosition[1]
  );
}

function isProjectPolygon(value: unknown): value is ProjectPolygon {
  if (!isRecord(value) || value.type !== "Polygon") {
    return false;
  }

  const { coordinates } = value;
  return (
    Array.isArray(coordinates) &&
    coordinates.length > 0 &&
    coordinates.every(isLinearRing)
  );
}

function isLaborRateMap(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }

  return Object.entries(value).every(
    ([workerType, rateUsd]) =>
      workerTypeSet.has(workerType) &&
      typeof rateUsd === "number" &&
      Number.isFinite(rateUsd) &&
      rateUsd > 0,
  );
}

const projectPolygonSchema = {
  type: Schema.Types.Mixed,
  required: true,
  validate: {
    validator: isProjectPolygon,
    message: "A valid GeoJSON Polygon is required.",
  },
};

const projectSchema = new Schema<ProjectDocument>(
  {
    _id: { type: String, required: true },
    companyId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true },
    address: { type: String, trim: true, maxlength: 240 },
    status: {
      type: String,
      required: true,
      enum: ["planning", "active", "completed", "archived"],
      default: "planning",
      index: true,
    },
    statusBeforeArchive: {
      type: String,
      enum: ["planning", "active", "completed"],
    },
    isDemoSeed: { type: Boolean, required: true, default: false },
    usZipCode: { type: String, required: true },
    usStateCode: { type: String, required: true },
    timeZone: { type: String, required: true },
    timeZoneHistory: [
      {
        timeZone: { type: String, required: true },
        effectiveAt: { type: Date, required: true },
        confirmedByAdminId: { type: String, required: true },
      },
    ],
    supervisorId: { type: String, required: true, index: true },
    assignedWorkerIds: { type: [String], required: true, default: [] },
    geofence: projectPolygonSchema,
    gpsAccuracyThresholdMeters: {
      type: Number,
      required: true,
      min: 1,
      max: 50,
      default: 50,
    },
    maxDailyHoursPerWorker: {
      type: Number,
      required: true,
      min: 0.25,
      max: 24,
      default: 8,
    },
    workPackageScheduleRevision: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    subZones: [
      {
        zoneId: { type: String, required: true },
        name: { type: String, required: true },
        geometry: projectPolygonSchema,
      },
    ],
    laborRatesUsd: {
      type: Schema.Types.Mixed,
      required: true,
      default: {},
      validate: {
        validator: isLaborRateMap,
        message: "Labor rates must be positive USD values keyed by worker type.",
      },
    },
    laborRateHistory: [
      {
        workerType: {
          type: String,
          required: true,
          enum: WORKER_TYPES,
        },
        rateUsd: { type: Number, required: true, min: 0.01 },
        effectiveAt: { type: Date, required: true },
        confirmedByAdminId: { type: String, required: true },
      },
    ],
    createdByAdminId: { type: String, required: true },
  },
  { timestamps: true, collection: "projects" },
);

export const Project: Model<ProjectDocument> =
  (mongoose.models as Record<string, Model<ProjectDocument>>)["Project"] ||
  model<ProjectDocument>("Project", projectSchema);
