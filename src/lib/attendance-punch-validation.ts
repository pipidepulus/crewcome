import { z } from "zod";

const uuidSchema = z.string().uuid();
const timestampSchema = z.string().datetime({ offset: true });

const clockComparisonSchema = z
  .object({
    serverTime: timestampSchema,
    clientRequestAt: timestampSchema,
    clientResponseAt: timestampSchema,
  })
  .strict();

export const attendancePunchSchema = z
  .object({
    action: z.enum(["clock_in", "clock_out"]),
    shiftId: uuidSchema,
    submissionId: uuidSchema,
    capturedAt: timestampSchema,
    syncedOffline: z.boolean().optional(),
    gps: z
      .object({
        lat: z.number().finite().min(-90).max(90),
        lng: z.number().finite().min(-180).max(180),
        accuracyMeters: z.number().finite().nonnegative(),
        deviceCapturedAt: timestampSchema,
      })
      .strict(),
    note: z.string().trim().max(500).optional(),
    clockComparison: clockComparisonSchema.optional(),
  })
  .strict();

export type AttendancePunchPayload = z.infer<typeof attendancePunchSchema>;
