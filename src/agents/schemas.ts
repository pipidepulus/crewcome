import { z } from "zod";
import {
  MaterialResearchMaterialIdSchema,
  MaterialWebSearchFindingSchema,
} from "../lib/material-research";

/**
 * Zod schemas for OpenAI Responses API workflow agent outputs.
 * Every model output must validate against its schema before being returned
 * to the caller. One retry is allowed before reporting failure.
 * Agents propose drafts only: they never auto-approve attendance, alter raw
 * telemetry, mutate allocations, or place supplier orders.
 */

const numberWord =
  "(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|" +
  "eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|" +
  "nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|" +
  "hundred|thousand|million)";
const numberToken =
  String.raw`(?:\d[\d,]*(?:\.\d+)?|${numberWord}(?:[\s-]+${numberWord})*)`;
const markedPriceAmountPattern =
  /(?:[$€£]\s*-?\d|\b(?:USD|EUR|GBP|CAD|AUD)\s*-?\d|\b-?\d[\d,]*(?:\.\d+)?\s*(?:USD|EUR|GBP|CAD|AUD|dollars?|euros?|pounds?|bucks?)\b)/i;
const spelledCurrencyAmountPattern = new RegExp(
  String.raw`\b${numberWord}(?:[\s-]+${numberWord})*\s+(?:US\s+)?(?:dollars?|euros?|pounds?|bucks?)\b`,
  "i",
);
const priceContextAmountPattern = new RegExp(
  String.raw`\b(?:unit\s+)?(?:price|prices|pricing|costs?|rates?|priced)\b\s*(?:(?:is|are|was|were|of|at|around|approximately|about|roughly|nearly|only|just|listed|quoted|per\s+(?:unit|bag|piece|item|ton|sf|sq\s*ft|cy))\s*){0,2}[:=]?\s*[$€£]?\s*${numberToken}\b`,
  "i",
);
const perUnitAmountPattern = new RegExp(
  String.raw`\b${numberToken}\s*(?:per\s+[a-z][a-z-]*|\/\s*[a-z][a-z-]*)\b`,
  "i",
);
const relativePricePattern =
  /\b\d[\d,]*(?:\.\d+)?\s*%\s*(?:cheaper|lower|higher|discount|increase|decrease|more\s+expensive)\b/i;

function containsPriceClaim(text: string): boolean {
  return (
    markedPriceAmountPattern.test(text) ||
    spelledCurrencyAmountPattern.test(text) ||
    priceContextAmountPattern.test(text) ||
    perUnitAmountPattern.test(text) ||
    relativePricePattern.test(text)
  );
}

export const MaterialPriceResearchSummarySchema = z
  .object({
    summary: z
      .string()
      .trim()
      .min(1)
      .max(1200)
      .refine((text) => !containsPriceClaim(text), {
        message: "AI-generated text must not contain price claims or amounts.",
      }),
    advisoryFlags: z
      .array(
        z
          .string()
          .trim()
          .min(1)
          .max(200)
          .refine((text) => !containsPriceClaim(text), {
            message: "AI-generated text must not contain price claims or amounts.",
          }),
      )
      .max(12),
  })
  .strict();

export type MaterialPriceResearchSummary = z.infer<
  typeof MaterialPriceResearchSummarySchema
>;

export const MaterialWebResearchDraftSchema =
  MaterialPriceResearchSummarySchema.extend({
    materials: z
      .array(
        z
          .object({
            materialId: MaterialResearchMaterialIdSchema,
            findings: z.array(MaterialWebSearchFindingSchema).max(3),
          })
          .strict(),
      )
      .min(1)
      .max(16),
  }).strict();

export type MaterialWebResearchDraft = z.infer<
  typeof MaterialWebResearchDraftSchema
>;

export type MaterialWebResearchResult = Omit<
  MaterialWebResearchDraft,
  "materials"
> & {
  materials: Array<{
    materialId: MaterialWebResearchDraft["materials"][number]["materialId"];
    findings: Array<
      MaterialWebResearchDraft["materials"][number]["findings"][number] & {
        sourceTitle: string;
      }
    >;
  }>;
};

export const AttendanceAuditResultSchema = z.object({
  projectId: z.string().min(1),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  totalApprovedHours: z.number().nonnegative(),
  totalAllocatedHours: z.number().nonnegative(),
  unallocatedHours: z.number().nonnegative(),
  reconciled: z.boolean(),
  discrepancyHours: z.number(),
  advisoryFlags: z.array(z.string()).default([]),
  requiresHumanReview: z.boolean(),
});

export type AttendanceAuditResult = z.infer<typeof AttendanceAuditResultSchema>;

export const FieldTriageResultSchema = z.object({
  reportId: z.string().min(1),
  projectId: z.string().min(1),
  severity: z.enum(["low", "medium", "high", "critical"]),
  category: z.enum(["attendance", "production", "safety", "material", "other"]),
  summary: z.string().min(1).max(500),
  recommendedAction: z.string().min(1).max(500),
  requiresSupervisorReview: z.boolean(),
  advisoryFlags: z.array(z.string()).default([]),
});

export type FieldTriageResult = z.infer<typeof FieldTriageResultSchema>;

export interface AgentResult<T> {
  draft: T;
  model: string;
  validated: boolean;
  retries: number;
  advisoryOnly: boolean;
}
