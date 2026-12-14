import { z } from "zod";

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return (
      !Number.isNaN(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    );
  }, "Work date must be a valid calendar date.");

const allocationSchema = z.object({
  workPackageId: z.string().regex(/^[a-f\d]{24}$/i),
  durationMs: z.number().int().safe().nonnegative(),
});

export const attendanceListQuerySchema = z.object({
  workDate: dateSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().regex(/^[a-f\d]{24}$/i).optional(),
});

const attendanceChangeBaseSchema = z.object({
  expectedUpdatedAt: z.string().datetime(),
  reason: z.string().trim().min(1).max(500),
});

export const attendanceChangeSchema = z.discriminatedUnion("action", [
  attendanceChangeBaseSchema.extend({
    action: z.literal("approval"),
    approvedHoursMs: z.number().int().safe().nonnegative(),
    allocations: z.array(allocationSchema).optional(),
    shiftApprovedHours: z
      .array(
        z.object({
          shiftId: z.string().uuid(),
          approvedHoursMs: z.number().int().safe().nonnegative(),
        }),
      )
      .optional(),
  }),
  attendanceChangeBaseSchema.extend({
    action: z.literal("allocation"),
    allocations: z.array(allocationSchema),
  }),
  attendanceChangeBaseSchema.extend({
    action: z.literal("rejection"),
  }),
]);
