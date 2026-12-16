import { z } from "zod";
import { MaterialResearchMaterialSchema } from "./material-research";
import { getMaterialQuoteScopeIssue } from "./material-quote-scope";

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
