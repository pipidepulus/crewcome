import { z } from "zod";
import { WORKER_TYPES } from "./worker-types";

export const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsedDate = new Date(`${value}T00:00:00.000Z`);
    return (
      Number.isFinite(parsedDate.getTime()) &&
      parsedDate.toISOString().slice(0, 10) === value
    );
  }, "Enter a valid calendar date.");

const workPackageFieldsSchema = z.object({
  name: z.string().trim().min(1).max(120),
  unit: z.enum(["CY", "SF", "ST", "LF", "EA"]),
  plannedQuantity: z.number().positive(),
  targetHours: z.number().positive(),
  primaryWorkerType: z.enum(WORKER_TYPES).optional(),
  subZoneId: z.string().trim().min(1).optional(),
  activityWindowStart: calendarDateSchema,
  activityWindowEnd: calendarDateSchema,
});

const workPackageLaborAssignmentSchema = z.object({
  workerId: z.string().regex(/^[a-f\d]{24}$/i),
  workDate: calendarDateSchema,
  plannedHours: z.number().positive().max(24),
});

function validateActivityWindow(
  input: {
    activityWindowStart: string;
    activityWindowEnd: string;
  },
  context: z.RefinementCtx,
): void {
  if (input.activityWindowStart > input.activityWindowEnd) {
    context.addIssue({
      code: "custom",
      message: "The activity window end must be on or after its start.",
      path: ["activityWindowEnd"],
    });
  }
}

export const createWorkPackageSchema = workPackageFieldsSchema
  .extend({
    primaryWorkerType: z.enum(WORKER_TYPES),
  })
  .superRefine(validateActivityWindow);

export const updateWorkPackageSchema = workPackageFieldsSchema
  .extend({
    expectedUpdatedAt: z.string().datetime(),
    laborSchedule: z.array(workPackageLaborAssignmentSchema).optional(),
  })
  .superRefine(validateActivityWindow);
