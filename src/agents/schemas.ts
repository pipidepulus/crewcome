import { z } from "zod";

/**
 * Zod schemas for AI Gateway workflow agent outputs.
 * Every model output must validate against its schema before being returned
 * to the caller. One retry is allowed before reporting failure.
 * Agents propose drafts only: they never auto-approve attendance, alter raw
 * telemetry, mutate allocations, or place supplier orders.
 */

export const MaterialQuoteDraftSchema = z.object({
  workPackageId: z.string().min(1),
  completedQuantity: z.number().positive(),
  unit: z.enum(["CY", "SF", "ST", "LF", "EA"]),
  supplierSource: z.enum(["estimation-pro", "serpapi-home-depot", "zinc-mcp"]),
  priceUsd: z.number().nonnegative(),
  isNonBinding: z.literal(true),
  advisoryFlags: z.array(z.string()).default([]),
});

export type MaterialQuoteDraft = z.infer<typeof MaterialQuoteDraftSchema>;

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

export interface AgentConfig {
  baseUrl: string;
}

export interface AgentResult<T> {
  draft: T;
  model: "openai/gpt-6-luna";
  validated: boolean;
  retries: number;
  advisoryOnly: boolean;
}
