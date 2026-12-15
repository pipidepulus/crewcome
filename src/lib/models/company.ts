import mongoose, { Schema, model, type Document, type Model } from "mongoose";

export interface CompanyDocument extends Document {
  name: string;
  isActive: boolean;
  adminBootstrapClerkUserId?: string;
}

const companySchema = new Schema<CompanyDocument>(
  {
    name: { type: String, required: true },
    isActive: { type: Boolean, required: true, default: true },
    adminBootstrapClerkUserId: { type: String },
  },
  { timestamps: true }
);

export const Company: Model<CompanyDocument> =
  (mongoose.models as Record<string, Model<CompanyDocument>>)["Company"] ||
  model<CompanyDocument>("Company", companySchema);
