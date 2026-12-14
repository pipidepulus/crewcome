import mongoose, { Schema, model, type Document, type Model } from "mongoose";
import { WORKER_TYPES, type WorkerType } from "../worker-types";
import type { GpsFlag, GpsStatus } from "../geo-validation";

export interface ClockReviewSignal {
  type:
    | "CLOCK_OFFSET"
    | "FUTURE_PUNCH"
    | "CHECKOUT_BEFORE_CHECKIN"
    | "TIME_ZONE_UNRESOLVED";
  detectedAt: Date;
  offsetRangeMs?: { minimum: number; maximum: number };
}

export interface AttendanceShiftGps {
  lat: number;
  lng: number;
  accuracyMeters: number;
  deviceCapturedAt: Date;
  flags: GpsFlag[];
  status: GpsStatus;
}

export interface RawAttendancePunch {
  submissionId: string;
  fingerprint: string;
  capturedAt: Date;
  serverReceivedAt: Date;
  syncedOffline?: boolean;
  gps: AttendanceShiftGps;
  note?: string;
  clockReviewSignals: ClockReviewSignal[];
}

export interface AttendanceShiftDailyPortion {
  workDate: string;
  durationMs: number;
  durationMinutes: number;
}

export interface AttendanceShiftSnapshot {
  shiftId: string;
  projectId: string;
  workerId: string;
  status: "open" | "closed" | "needs_review";
  timeZone?: string;
  timeZoneEffectiveAt?: Date;
  workerType?: WorkerType;
  rateUsd?: number;
  rateEffectiveAt?: Date;
  checkIn: RawAttendancePunch;
  checkOut?: RawAttendancePunch;
  dailyPortions: AttendanceShiftDailyPortion[];
  createdAt: Date;
  updatedAt: Date;
}

export type AttendanceShiftDocument = AttendanceShiftSnapshot & Document;

const clockReviewSignalSchema = new Schema<ClockReviewSignal>(
  {
    type: {
      type: String,
      required: true,
      enum: [
        "CLOCK_OFFSET",
        "FUTURE_PUNCH",
        "CHECKOUT_BEFORE_CHECKIN",
        "TIME_ZONE_UNRESOLVED",
      ],
    },
    detectedAt: { type: Date, required: true },
    offsetRangeMs: {
      minimum: { type: Number },
      maximum: { type: Number },
    },
  },
  { _id: false },
);

const rawPunchSchema = new Schema<RawAttendancePunch>(
  {
    submissionId: { type: String, required: true },
    fingerprint: { type: String, required: true },
    capturedAt: { type: Date, required: true },
    serverReceivedAt: { type: Date, required: true },
    syncedOffline: { type: Boolean },
    gps: {
      lat: { type: Number, required: true, min: -90, max: 90 },
      lng: { type: Number, required: true, min: -180, max: 180 },
      accuracyMeters: { type: Number, required: true, min: 0 },
      deviceCapturedAt: { type: Date, required: true },
      flags: {
        type: [String],
        required: true,
        enum: ["LOW_GPS_ACCURACY", "OUTSIDE_PERIMETER"],
        default: [],
      },
      status: {
        type: String,
        required: true,
        enum: ["VERIFIED_IN_ZONE", "LOW_GPS_ACCURACY", "OUTSIDE_PERIMETER"],
      },
    },
    note: { type: String, maxlength: 500 },
    clockReviewSignals: {
      type: [clockReviewSignalSchema],
      required: true,
      default: [],
    },
  },
  { _id: false },
);

const dailyPortionSchema = new Schema<AttendanceShiftDailyPortion>(
  {
    workDate: { type: String, required: true },
    durationMs: { type: Number, required: true, min: 0 },
    durationMinutes: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const attendanceShiftSchema = new Schema<AttendanceShiftDocument>(
  {
    shiftId: { type: String, required: true },
    projectId: { type: String, required: true },
    workerId: { type: String, required: true },
    status: {
      type: String,
      required: true,
      enum: ["open", "closed", "needs_review"],
    },
    timeZone: { type: String },
    timeZoneEffectiveAt: { type: Date },
    workerType: { type: String, enum: WORKER_TYPES },
    rateUsd: { type: Number, min: 0.01 },
    rateEffectiveAt: { type: Date },
    checkIn: { type: rawPunchSchema, required: true },
    checkOut: { type: rawPunchSchema },
    dailyPortions: {
      type: [dailyPortionSchema],
      required: true,
      default: [],
    },
  },
  { timestamps: true, collection: "attendance_shifts" },
);

attendanceShiftSchema.index(
  { projectId: 1, workerId: 1, shiftId: 1 },
  { unique: true },
);
attendanceShiftSchema.index(
  { projectId: 1, workerId: 1, "checkIn.submissionId": 1 },
  { unique: true },
);
attendanceShiftSchema.index(
  { projectId: 1, workerId: 1, "checkOut.submissionId": 1 },
  {
    unique: true,
    partialFilterExpression: { "checkOut.submissionId": { $type: "string" } },
  },
);
attendanceShiftSchema.index(
  { projectId: 1, workerId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: "open" },
  },
);
attendanceShiftSchema.index({ projectId: 1, status: 1, updatedAt: -1 });

export const AttendanceShift: Model<AttendanceShiftDocument> =
  (mongoose.models as Record<string, Model<AttendanceShiftDocument>>)[
    "AttendanceShift"
  ] ||
  model<AttendanceShiftDocument>("AttendanceShift", attendanceShiftSchema);
