import { z } from "zod";
import { calendarDateSchema } from "./work-package-validation";

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i);

const gpsInputSchema = z
  .object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
    accuracyMeters: z.number().finite().nonnegative(),
    deviceCapturedAt: z.string().datetime({ offset: true }),
    syncedOffline: z.boolean().optional(),
  })
  .strict();

const photoUrlSchema = z
  .string()
  .url()
  .max(2048)
  .refine((value) => /^https:\/\//i.test(value), "Photo URLs must use HTTPS.");

const aiAssistedSchema = z
  .object({
    model: z.literal("gpt-6-luna"),
    originalPromptText: z.string().trim().min(1).max(2000),
    confidence: z.number().finite().min(0).max(1),
  })
  .strict();

export const createProductionReportSchema = z
  .object({
    workPackageId: objectIdSchema,
    workDate: calendarDateSchema,
    completedQuantity: z.number().finite().nonnegative(),
    clientSubmissionId: z.string().uuid().optional(),
    gps: gpsInputSchema,
    photoId: objectIdSchema.optional(),
    photoUrl: photoUrlSchema.optional(),
    notes: z.string().trim().max(1000).optional(),
    aiAssisted: aiAssistedSchema.optional(),
  })
  .strict();

export const productionReportListQuerySchema = z
  .object({
    workDate: calendarDateSchema.optional(),
    status: z.enum(["pending", "validated", "rejected"]).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: objectIdSchema.optional(),
  })
  .strict();

export const productionReportIdSchema = objectIdSchema;

export const reviewProductionReportSchema = z.discriminatedUnion("status", [
  z
    .object({
      status: z.literal("validated"),
      adjustedQuantity: z.number().finite().nonnegative().optional(),
    })
    .strict(),
  z.object({ status: z.literal("rejected") }).strict(),
]);
