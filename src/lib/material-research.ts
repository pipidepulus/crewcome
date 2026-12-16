import { z } from "zod";

export const MATERIAL_RESEARCH_CATALOG = [
  {
    id: "ready-mix-concrete-4000-psi",
    label: "Ready-mix concrete, 4,000 PSI",
    unit: "CY",
  },
  {
    id: "concrete-mix-80-lb-bag",
    label: "Concrete mix, 80-lb bag",
    unit: "bag",
  },
  {
    id: "portland-cement-94-lb-bag",
    label: "Portland cement, 94-lb bag",
    unit: "bag",
  },
  {
    id: "rebar-number-4-20-ft",
    label: "#4 rebar, 20-ft bar",
    unit: "bar",
  },
  {
    id: "spf-lumber-2x4x8-ft",
    label: "SPF lumber, 2x4x8 ft",
    unit: "board",
  },
  {
    id: "drywall-half-inch-4x8-ft",
    label: "1/2-in drywall, 4x8 ft",
    unit: "sheet",
  },
  {
    id: "crushed-stone-number-57",
    label: "#57 crushed stone",
    unit: "ton",
  },
  {
    id: "plywood-3-4-in-4x8-ft",
    label: "3/4-in plywood, 4x8 ft",
    unit: "sheet",
  },
  {
    id: "osb-7-16-in-4x8-ft",
    label: "7/16-in OSB, 4x8 ft",
    unit: "sheet",
  },
  {
    id: "spf-lumber-2x6x8-ft",
    label: "SPF lumber, 2x6x8 ft",
    unit: "board",
  },
  {
    id: "pressure-treated-pine-2x4x8-ft",
    label: "Pressure-treated pine, 2x4x8 ft",
    unit: "board",
  },
  {
    id: "asphalt-shingles-3-tab",
    label: "3-tab asphalt shingles",
    unit: "bundle",
  },
  {
    id: "fiberglass-insulation-r13-15x93-in",
    label: "R-13 fiberglass batt insulation, 15x93 in",
    unit: "package",
  },
  {
    id: "type-s-mortar-80-lb-bag",
    label: "Type S mortar mix, 80-lb bag",
    unit: "bag",
  },
  {
    id: "pvc-schedule-40-2-in-10-ft",
    label: "Schedule 40 PVC pipe, 2-in diameter, 10-ft length",
    unit: "length",
  },
  {
    id: "emt-conduit-half-in-10-ft",
    label: "EMT conduit, 1/2-in diameter, 10-ft length",
    unit: "length",
  },
] as const;

export type MaterialResearchMaterialId =
  (typeof MATERIAL_RESEARCH_CATALOG)[number]["id"];

export const MaterialResearchMaterialIdSchema = z.string().refine(
  (value): value is MaterialResearchMaterialId =>
    MATERIAL_RESEARCH_CATALOG.some((material) => material.id === value),
  { message: "Material is not in the predefined research catalog." },
);

const explicitUsdAmountPattern =
  /(?:\$\s*\d[\d,]*(?:\.\d{1,2})?|\bUSD\s*\d[\d,]*(?:\.\d{1,2})?|\b\d[\d,]*(?:\.\d{1,2})?\s*USD\b)/i;

export const ListedUsdPriceTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => explicitUsdAmountPattern.test(value), {
    message: "A listed price must include an explicit USD amount.",
  });

export const MaterialWebSearchFindingSchema = z
  .object({
    item: z.string().trim().min(1).max(300),
    priceText: ListedUsdPriceTextSchema,
    sourceUrl: z.string().url().max(2048),
  })
  .strict();

export const MaterialResearchFindingSchema =
  MaterialWebSearchFindingSchema.extend({
    sourceTitle: z.string().trim().min(1).max(300),
  }).strict();

export const MaterialResearchMaterialSchema = z
  .object({
    materialId: MaterialResearchMaterialIdSchema,
    label: z.string().trim().min(1).max(200),
    requestedQuantity: z.number().finite().positive(),
    requestedUnit: z.string().trim().min(1).max(40),
    status: z.enum(["found", "no-results"]),
    findings: z.array(MaterialResearchFindingSchema).max(3),
  })
  .strict()
  .superRefine((material, context) => {
    if (material.status === "found" && material.findings.length === 0) {
      context.addIssue({
        code: "custom",
        message: "A found material must include at least one sourced listing.",
        path: ["findings"],
      });
    }

    if (material.status === "no-results" && material.findings.length > 0) {
      context.addIssue({
        code: "custom",
        message: "A material with listings cannot have no-results status.",
        path: ["findings"],
      });
    }
  });

export type MaterialResearchFinding = z.infer<
  typeof MaterialResearchFindingSchema
>;
export type MaterialResearchMaterial = z.infer<
  typeof MaterialResearchMaterialSchema
>;
