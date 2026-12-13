import mongoose, { Schema, model, type Document, type Model } from "mongoose";
import {
  REPORT_EXPORT_TYPES,
  type ReportExportDateRange,
  type ReportExportType,
} from "@/services/report-export";

export type ReportExportFormat = "csv" | "json";

export interface ReportExportLogDocument extends Document {
  companyId: string;
  exportedByAdminId: string;
  projectIds: string[];
  reportType: ReportExportType | "full_bundle";
  format: ReportExportFormat;
  dateRange: ReportExportDateRange;
  createdAt: Date;
}

const reportExportLogSchema = new Schema<ReportExportLogDocument>(
  {
    companyId: { type: String, required: true, index: true },
    exportedByAdminId: { type: String, required: true },
    projectIds: { type: [String], required: true, default: [] },
    reportType: {
      type: String,
      required: true,
      enum: [...REPORT_EXPORT_TYPES, "full_bundle"],
    },
    format: { type: String, required: true, enum: ["csv", "json"] },
    dateRange: {
      startDate: { type: String, required: true },
      endDate: { type: String, required: true },
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: "report_export_logs",
  },
);

export const ReportExportLog: Model<ReportExportLogDocument> =
  (mongoose.models as Record<string, Model<ReportExportLogDocument>>)[
    "ReportExportLog"
  ] ||
  model<ReportExportLogDocument>("ReportExportLog", reportExportLogSchema);
