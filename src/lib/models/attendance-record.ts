import mongoose, { Schema, model, type Document, type Model } from "mongoose";
import { WORKER_TYPES, type WorkerType } from "../worker-types";

export interface ShiftLaborAttribution {
  shiftId: string;
  approvedHoursMs: number;
  workerType: WorkerType;
  rateUsd: number;
  rateEffectiveAt: Date;
  shiftStartedAt: Date;
}

export interface AttendanceGpsFlag {
  shiftId?: string;
  action?: "clock_in" | "clock_out";
  lowAccuracy: boolean;
  outsidePerimeter: boolean;
  lat: number;
  lng: number;
  accuracyMeters: number;
  deviceCapturedAt: Date;
}

export interface AttendanceClockReviewSignal {
  shiftId?: string;
  action?: "clock_in" | "clock_out";
  type:
    | "CLOCK_OFFSET"
    | "FUTURE_PUNCH"
    | "CHECKOUT_BEFORE_CHECKIN"
    | "TIME_ZONE_UNRESOLVED";
  detectedAt: Date;
  offsetRangeMs?: { minimum: number; maximum: number };
}

export type AttendanceReviewStatus = "pending" | "approved" | "rejected";

export interface AttendanceAuditSnapshot {
  reviewStatus: AttendanceReviewStatus;
  approvedHours: number;
  allocatedPackageHours: Array<{
    workPackageId: string;
    durationMs: number;
  }>;
  unallocatedHours: number;
  shiftApprovedHours?: Array<{ shiftId: string; approvedHoursMs: number }>;
}

export interface AttendanceAuditEntry {
  action: "approved" | "adjusted" | "allocated" | "rejected";
  actorId: string;
  actorProfileId: string;
  at: Date;
  reason: string;
  previous: AttendanceAuditSnapshot;
  updated: AttendanceAuditSnapshot;
}

export interface AttendanceRecordDocument extends Document {
  projectId: string;
  workerId: string;
  workDate: string; // ISO date string YYYY-MM-DD
  checkIn?: Date;
  checkOut?: Date;
  reviewStatus?: AttendanceReviewStatus;
  approvedHours: number; // milliseconds, approved by supervisor/admin
  approvedBy: string; // clerk user id of the approver
  approvedAt?: Date;
  allocatedPackageHours: Array<{
    workPackageId: string;
    durationMs: number;
  }>;
  shiftLaborAttributions: ShiftLaborAttribution[];
  unallocatedHours: number; // milliseconds
  attendanceAuditTrail?: AttendanceAuditEntry[];
  rawPunchPreserved: boolean; // true if raw punch/telemetry was not overwritten
  gpsFlags?: AttendanceGpsFlag[];
  clockReviewSignals: AttendanceClockReviewSignal[];
  laborCostConsolidation?: {
    status: "confirmed" | "needs_review";
    current: {
      totalCostUsd: number;
      packageCosts: Array<{ workPackageId: string; costUsd: number }>;
      unallocatedCostUsd: number;
    };
    auditTrail: Array<{
      previous?: {
        totalCostUsd: number;
        packageCosts: Array<{ workPackageId: string; costUsd: number }>;
        unallocatedCostUsd: number;
      };
      updated: {
        totalCostUsd: number;
        packageCosts: Array<{ workPackageId: string; costUsd: number }>;
        unallocatedCostUsd: number;
      };
      byAdminId: string;
      at: Date;
      reason: string;
    }>;
  };
  laborRateCorrections: Array<{
    shiftId: string;
    previous: {
      workerType: WorkerType;
      rateUsd: number;
      rateEffectiveAt: Date;
    };
    updated: {
      workerType: WorkerType;
      rateUsd: number;
      rateEffectiveAt: Date;
    };
    byAdminId: string;
    at: Date;
    reason: string;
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
    reviewStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },
    approvedHours: { type: Number, required: true, default: 0 },
    approvedBy: { type: String, required: true },
    approvedAt: { type: Date },
    allocatedPackageHours: [
      {
        workPackageId: { type: String, required: true },
        durationMs: { type: Number, required: true },
      },
    ],
    attendanceAuditTrail: {
      type: [
        new Schema<AttendanceAuditEntry>(
          {
            action: {
              type: String,
              required: true,
              enum: ["approved", "adjusted", "allocated", "rejected"],
            },
            actorId: { type: String, required: true },
            actorProfileId: { type: String, required: true },
            at: { type: Date, required: true },
            reason: { type: String, required: true },
            previous: {
              reviewStatus: {
                type: String,
                required: true,
                enum: ["pending", "approved", "rejected"],
              },
              approvedHours: { type: Number, required: true, min: 0 },
              allocatedPackageHours: [
                {
                  workPackageId: { type: String, required: true },
                  durationMs: { type: Number, required: true, min: 0 },
                },
              ],
              unallocatedHours: { type: Number, required: true, min: 0 },
              shiftApprovedHours: [
                {
                  shiftId: { type: String, required: true },
                  approvedHoursMs: { type: Number, required: true, min: 0 },
                },
              ],
            },
            updated: {
              reviewStatus: {
                type: String,
                required: true,
                enum: ["pending", "approved", "rejected"],
              },
              approvedHours: { type: Number, required: true, min: 0 },
              allocatedPackageHours: [
                {
                  workPackageId: { type: String, required: true },
                  durationMs: { type: Number, required: true, min: 0 },
                },
              ],
              unallocatedHours: { type: Number, required: true, min: 0 },
              shiftApprovedHours: [
                {
                  shiftId: { type: String, required: true },
                  approvedHoursMs: { type: Number, required: true, min: 0 },
                },
              ],
            },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    shiftLaborAttributions: {
      type: [
        new Schema<ShiftLaborAttribution>(
          {
            shiftId: { type: String, required: true },
            approvedHoursMs: { type: Number, required: true, min: 0 },
            workerType: {
              type: String,
              required: true,
              enum: WORKER_TYPES,
            },
            rateUsd: { type: Number, required: true, min: 0.01 },
            rateEffectiveAt: { type: Date, required: true },
            shiftStartedAt: { type: Date, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
      validate: {
        validator: (attributions: ShiftLaborAttribution[]) =>
          new Set(attributions.map(({ shiftId }) => shiftId)).size ===
          attributions.length,
        message: "Shift labor attribution IDs must be unique per work date.",
      },
    },
    unallocatedHours: { type: Number, required: true, default: 0 },
    rawPunchPreserved: { type: Boolean, required: true, default: true },
    gpsFlags: [
      {
        shiftId: { type: String },
        action: { type: String, enum: ["clock_in", "clock_out"] },
        lowAccuracy: { type: Boolean, required: true },
        outsidePerimeter: { type: Boolean, required: true },
        lat: { type: Number, required: true },
        lng: { type: Number, required: true },
        accuracyMeters: { type: Number, required: true },
        deviceCapturedAt: { type: Date, required: true },
      },
    ],
    clockReviewSignals: {
      type: [
      {
        shiftId: { type: String },
        action: { type: String, enum: ["clock_in", "clock_out"] },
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
      ],
      default: [],
    },
    laborCostConsolidation: {
      status: { type: String, enum: ["confirmed", "needs_review"] },
      current: {
        totalCostUsd: { type: Number, min: 0 },
        packageCosts: [
          {
            workPackageId: { type: String, required: true },
            costUsd: { type: Number, required: true, min: 0 },
          },
        ],
        unallocatedCostUsd: { type: Number, min: 0 },
      },
      auditTrail: [
        {
          previous: {
            totalCostUsd: { type: Number, min: 0 },
            packageCosts: [
              {
                workPackageId: { type: String, required: true },
                costUsd: { type: Number, required: true, min: 0 },
              },
            ],
            unallocatedCostUsd: { type: Number, min: 0 },
          },
          updated: {
            totalCostUsd: { type: Number, required: true, min: 0 },
            packageCosts: [
              {
                workPackageId: { type: String, required: true },
                costUsd: { type: Number, required: true, min: 0 },
              },
            ],
            unallocatedCostUsd: { type: Number, required: true, min: 0 },
          },
          byAdminId: { type: String, required: true },
          at: { type: Date, required: true },
          reason: { type: String, required: true },
        },
      ],
    },
    laborRateCorrections: [
      {
        shiftId: { type: String, required: true },
        previous: {
          workerType: { type: String, required: true, enum: WORKER_TYPES },
          rateUsd: { type: Number, required: true, min: 0.01 },
          rateEffectiveAt: { type: Date, required: true },
        },
        updated: {
          workerType: { type: String, required: true, enum: WORKER_TYPES },
          rateUsd: { type: Number, required: true, min: 0.01 },
          rateEffectiveAt: { type: Date, required: true },
        },
        byAdminId: { type: String, required: true },
        at: { type: Date, required: true },
        reason: { type: String, required: true },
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
