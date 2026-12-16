import { z } from "zod";
import { MaterialResearchMaterialSchema } from "./material-research";
import { getMaterialQuoteScopeIssue } from "./material-quote-scope";

const SupplierSourceSchema = z.enum([
  "zinc_mcp",
  "cintra_supply_mcp",
  "ssg_mfg_mcp",
  "serpapi_home_depot",
  "omnicost_mcp", // Legacy snapshots only.
]);
const SupplierStatusSchema = z.enum([
  "available",
  "unavailable",
  "not-applicable",
  "requires-confirmation",
  "pending",
]);
const SupplierPriceKindSchema = z.enum([
  "catalog_price",
  "catalog_benchmark",
  "budgetary_estimate",
  "supplier_quote",
]);

const SupplierItemPriceDtoSchema = z.object({
  item: z.string().min(1),
  priceUsd: z.number().positive(),
  unit: z.string().min(1),
  kind: SupplierPriceKindSchema,
  observedAt: z.string().datetime(),
  sourceUrl: z.string().url().optional(),
});

const SupplierPriceResultDtoSchema = z.object({
  source: SupplierSourceSchema,
  status: SupplierStatusSchema,
  checkedAt: z.string().datetime(),
  items: z.array(SupplierItemPriceDtoSchema),
  message: z.string().optional(),
  error: z.string().optional(),
  externalReference: z.string().optional(),
});

export const MaterialQuoteDtoSchema = z.object({
  id: z.string().regex(/^[a-f\d]{24}$/i),
  projectId: z.string().min(1),
  title: z.string().min(1),
  query: z.string().min(1).optional(),
  requestedQuantity: z.number().finite().positive().optional(),
  requestedUnit: z.string().min(1).optional(),
  status: z.enum(["draft", "saved"]),
  isNonBinding: z.literal(true),
  aiSummary: z.string().min(1),
  advisoryFlags: z.array(z.string()),
  aiModel: z.string().min(1),
  providerResults: z.array(SupplierPriceResultDtoSchema),
  researchMaterials: z.array(MaterialResearchMaterialSchema).min(1).optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
}).superRefine((quote, context) => {
  const scopeIssue = getMaterialQuoteScopeIssue(quote);
  if (scopeIssue) {
    context.addIssue({
      code: "custom",
      message: scopeIssue.message,
    });
  }
});

export const MaterialQuoteListResponseSchema = z.object({
  quotes: z.array(MaterialQuoteDtoSchema),
});

export const MaterialQuoteResponseSchema = z.object({
  quote: MaterialQuoteDtoSchema,
});

export type MaterialQuoteDto = z.infer<typeof MaterialQuoteDtoSchema>;
export type SupplierPriceResultDto = z.infer<
  typeof SupplierPriceResultDtoSchema
>;
