import mongoose, { Schema, model, type Document, type Model } from "mongoose";
import type {
  LegacySupplierPriceKind,
  LegacySupplierPriceResult,
  LegacySupplierResultStatus,
  LegacySupplierSource,
} from "../material-quote-legacy-types";
import {
  MATERIAL_RESEARCH_CATALOG,
  type MaterialResearchMaterial,
} from "../material-research";
import type { MaterialQuoteDto } from "../material-quote-dto";
import { getMaterialQuoteScopeIssue } from "../material-quote-scope";

export type MaterialQuoteStatus = "draft" | "saved";

export interface MaterialQuoteDocument extends Document {
  companyId: string;
  projectId: string;
  createdByUserId: string;
  title: string;
  query?: string;
  requestedQuantity?: number;
  requestedUnit?: string;
  status: MaterialQuoteStatus;
  isNonBinding: true;
  aiSummary: string;
  advisoryFlags: string[];
  aiModel: string;
  providerResults: LegacySupplierPriceResult[];
  researchMaterials?: MaterialResearchMaterial[];
  createdAt: Date;
  updatedAt: Date;
}

const supplierItemPriceSchema = new Schema(
  {
    item: { type: String, required: true, trim: true, maxlength: 300 },
    priceUsd: { type: Number, required: true, min: Number.MIN_VALUE },
    unit: { type: String, required: true, trim: true, maxlength: 80 },
    kind: {
      type: String,
      required: true,
      enum: [
        "catalog_price",
        "catalog_benchmark",
        "budgetary_estimate",
        "supplier_quote",
      ] satisfies LegacySupplierPriceKind[],
    },
    observedAt: { type: Date, required: true },
    sourceUrl: { type: String, trim: true, maxlength: 2048 },
  },
  { _id: false, strict: "throw" },
);

const supplierPriceResultSchema = new Schema(
  {
    source: {
      type: String,
      required: true,
      enum: [
        "zinc_mcp",
        "cintra_supply_mcp",
        "ssg_mfg_mcp",
        "serpapi_home_depot",
        "omnicost_mcp", // Legacy snapshots only.
      ] satisfies LegacySupplierSource[],
    },
    status: {
      type: String,
      required: true,
      enum: [
        "available",
        "unavailable",
        "not-applicable",
        "requires-confirmation",
        "pending",
      ] satisfies LegacySupplierResultStatus[],
    },
    checkedAt: { type: Date, required: true },
    items: { type: [supplierItemPriceSchema], default: [] },
    message: { type: String, trim: true, maxlength: 1000 },
    error: { type: String, trim: true, maxlength: 1000 },
    externalReference: { type: String, trim: true, maxlength: 200 },
  },
  { _id: false, strict: "throw" },
);

const researchFindingSchema = new Schema(
  {
    item: { type: String, required: true, trim: true, maxlength: 300 },
    priceText: { type: String, required: true, trim: true, maxlength: 200 },
    sourceTitle: { type: String, required: true, trim: true, maxlength: 300 },
    sourceUrl: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2048,
      match: /^https?:\/\//i,
    },
  },
  { _id: false, strict: "throw" },
);

const researchMaterialSchema = new Schema(
  {
    materialId: {
      type: String,
      required: true,
      enum: MATERIAL_RESEARCH_CATALOG.map((material) => material.id),
    },
    label: { type: String, required: true, trim: true, maxlength: 200 },
    requestedQuantity: {
      type: Number,
      required: true,
      min: Number.MIN_VALUE,
    },
    requestedUnit: { type: String, required: true, trim: true, maxlength: 40 },
    status: { type: String, required: true, enum: ["found", "no-results"] },
    findings: { type: [researchFindingSchema], required: true, default: [] },
  },
  { _id: false, strict: "throw" },
);

const materialQuoteSchema = new Schema<MaterialQuoteDocument>(
  {
    companyId: { type: String, required: true, index: true },
    projectId: { type: String, required: true, index: true },
    createdByUserId: { type: String, required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    query: { type: String, trim: true, maxlength: 200 },
    requestedQuantity: { type: Number, min: Number.MIN_VALUE },
    requestedUnit: { type: String, trim: true, maxlength: 40 },
    status: {
      type: String,
      required: true,
      enum: ["draft", "saved"],
      default: "draft",
    },
    isNonBinding: {
      type: Boolean,
      required: true,
      default: true,
      validate: {
        validator: (value: boolean) => value === true,
        message: "Internal price-research snapshots must remain non-binding.",
      },
    },
    aiSummary: { type: String, required: true, trim: true, maxlength: 1200 },
    advisoryFlags: {
      type: [{ type: String, trim: true, maxlength: 200 }],
      default: [],
    },
    aiModel: { type: String, required: true, trim: true, maxlength: 100 },
    providerResults: {
      type: [supplierPriceResultSchema],
      required: true,
      validate: {
        validator(results: Array<{ source: LegacySupplierSource }>) {
          return new Set(results.map((result) => result.source)).size === results.length;
        },
        message: "Each provider may appear only once in a price research snapshot.",
      },
    },
    researchMaterials: {
      type: [researchMaterialSchema],
      default: undefined,
    },
  },
  { timestamps: true, strict: "throw" },
);

materialQuoteSchema.index({ companyId: 1, projectId: 1, createdAt: -1 });
materialQuoteSchema.index({ companyId: 1, projectId: 1, status: 1 });
materialQuoteSchema.pre("validate", function () {
  const scopeIssue = getMaterialQuoteScopeIssue(this);
  if (scopeIssue) {
    this.invalidate(scopeIssue.path, scopeIssue.message);
  }
});

export const MaterialQuote: Model<MaterialQuoteDocument> =
  (mongoose.models as Record<string, Model<MaterialQuoteDocument>>)[
    "MaterialQuote"
  ] || model<MaterialQuoteDocument>("MaterialQuote", materialQuoteSchema);

export function serializeMaterialQuote(
  quote: MaterialQuoteDocument,
): MaterialQuoteDto {
  return {
    id: quote._id.toString(),
    projectId: quote.projectId,
    title: quote.title,
    ...(quote.query ? { query: quote.query } : {}),
    ...(quote.requestedQuantity !== undefined
      ? { requestedQuantity: quote.requestedQuantity }
      : {}),
    ...(quote.requestedUnit ? { requestedUnit: quote.requestedUnit } : {}),
    status: quote.status,
    isNonBinding: true,
    aiSummary: quote.aiSummary,
    advisoryFlags: [...quote.advisoryFlags],
    aiModel: quote.aiModel,
    providerResults: quote.providerResults.map((result) => ({
      source: result.source,
      status: result.status,
      checkedAt: result.checkedAt.toISOString(),
      items: result.items.map((item) => ({
        item: item.item,
        priceUsd: item.priceUsd,
        unit: item.unit,
        kind: item.kind,
        observedAt: item.observedAt.toISOString(),
        ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
      })),
      ...(result.message ? { message: result.message } : {}),
      ...(result.error ? { error: result.error } : {}),
      ...(result.externalReference
        ? { externalReference: result.externalReference }
        : {}),
    })),
    ...(quote.researchMaterials?.length
      ? {
          researchMaterials: quote.researchMaterials.map((material) => ({
            materialId: material.materialId,
            label: material.label,
            requestedQuantity: material.requestedQuantity,
            requestedUnit: material.requestedUnit,
            status: material.status,
            findings: material.findings.map((finding) => ({
              item: finding.item,
              priceText: finding.priceText,
              sourceTitle: finding.sourceTitle,
              sourceUrl: finding.sourceUrl,
            })),
          })),
        }
      : {}),
    createdAt: quote.createdAt.toISOString(),
    updatedAt: quote.updatedAt.toISOString(),
  };
}
