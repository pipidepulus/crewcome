import mongoose, { Schema, model, type Document, type Model } from "mongoose";

export interface AttendanceRecordDocument extends Document {
  projectId: string;
  workerId: string;
  workDate: string; // ISO date string YYYY-MM-DD
  checkIn?: Date;
  checkOut?: Date;
  approvedHours: number; // milliseconds, approved by supervisor/admin
  approvedBy: string; // clerk user id of the approver
  approvedAt?: Date;
  allocatedPackageHours: Array<{
    workPackageId: string;
    durationMs: number;
  }>;
  unallocatedHours: number; // milliseconds
  rawPunchPreserved: boolean; // true if raw punch/telemetry was not overwritten
  gpsFlags?: Array<{
    lowAccuracy: boolean;
    outsidePerimeter: boolean;
    lat: number;
    lng: number;
    accuracyMeters: number;
    deviceCapturedAt: Date;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const attendanceRecordSchema = new Schema<AttendanceRecordDocument>(
  {
    projectId: { type: String, required: true, index: true },
    workerId: { type: String, required: true, index: true },
    workDate: { type: String, required: true, index: true },
    checkIn: { type: Date },
    checkOut: { type: Date },
    approvedHours: { type: Number, required: true, default: 0 },
    approvedBy: { type: String, required: true },
    approvedAt: { type: Date },
    allocatedPackageHours: [
      {
        workPackageId: { type: String, required: true },
        durationMs: { type: Number, required: true },
      },
    ],
    unallocatedHours: { type: Number, required: true, default: 0 },
    rawPunchPreserved: { type: Boolean, required: true, default: true },
    gpsFlags: [
      {
        lowAccuracy: { type: Boolean, required: true },
        outsidePerimeter: { type: Boolean, required: true },
        lat: { type: Number, required: true },
        lng: { type: Number, required: true },
        accuracyMeters: { type: Number, required: true },
        deviceCapturedAt: { type: Date, required: true },
      },
    ],
  },
  { timestamps: true }
);

attendanceRecordSchema.index(
  { projectId: 1, workerId: 1, workDate: 1 },
  { unique: true }
);

export const AttendanceRecord: Model<AttendanceRecordDocument> =
  (mongoose.models as Record<string, Model<AttendanceRecordDocument>>)[
    "AttendanceRecord"
  ] ||
  model<AttendanceRecordDocument>("AttendanceRecord", attendanceRecordSchema);
