import { z } from "zod";
import { WORKER_TYPES, type WorkerType } from "./worker-types";

const profileIdSchema = z.string().regex(/^[a-f\d]{24}$/i);
const positionSchema = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);

const polygonSchema = z.object({
  type: z.literal("Polygon"),
  coordinates: z
    .array(
      z
        .array(positionSchema)
        .min(4)
        .refine((ring) => {
          const first = ring[0];
          const last = ring[ring.length - 1];
          return first[0] === last[0] && first[1] === last[1];
        }, "Polygon rings must be closed."),
    )
    .min(1),
});

export const projectSubZoneSchema = z.object({
  zoneId: z.string().trim().min(1),
  name: z.string().trim().min(1).max(120),
  geometry: polygonSchema,
});
export const projectSubZonesSchema = z.array(projectSubZoneSchema);

const workerTypeSet = new Set<string>(WORKER_TYPES);

export const projectConfigurationSchema = z.object({
  name: z.string().trim().min(1).max(120),
  code: z.string().trim().min(1).max(32),
  address: z
    .string()
    .trim()
    .max(240)
    .optional()
    .transform((address) => address || undefined),
  usZipCode: z.string().regex(/^\d{5}(?:-\d{4})?$/),
  usStateCode: z.string().regex(/^[A-Z]{2}$/),
  timeZone: z
    .string()
    .min(1)
    .refine((timeZone) => {
      try {
        new Intl.DateTimeFormat("en-US", { timeZone });
        return true;
      } catch (error) {
        if (error instanceof RangeError) {
          return false;
        }
        throw error;
      }
    }, "Select a valid IANA time zone."),
  supervisorId: profileIdSchema,
  assignedWorkerIds: z
    .array(profileIdSchema)
    .refine((profileIds) => new Set(profileIds).size === profileIds.length),
  geofence: polygonSchema,
  gpsAccuracyThresholdMeters: z.number().int().min(1).max(50).default(50),
  subZones: projectSubZonesSchema.default([]),
  laborRatesUsd: z
    .record(z.string(), z.number().positive())
    .superRefine((rates, context) => {
      for (const workerType of Object.keys(rates)) {
        if (!workerTypeSet.has(workerType)) {
          context.addIssue({
            code: "custom",
            message: `Unsupported worker type: ${workerType}.`,
            path: [workerType],
          });
        }
      }
    }),
});

export type ProjectConfigurationInput = z.infer<
  typeof projectConfigurationSchema
>;

export function isWorkerType(value: string): value is WorkerType {
  return WORKER_TYPES.some((workerType) => workerType === value);
}

export function toWorkerRates(
  rates: ProjectConfigurationInput["laborRatesUsd"],
): Partial<Record<WorkerType, number>> {
  const result: Partial<Record<WorkerType, number>> = {};
  for (const [workerType, rateUsd] of Object.entries(rates)) {
    if (!isWorkerType(workerType)) {
      throw new Error(`Unsupported worker type: ${workerType}.`);
    }
    result[workerType] = rateUsd;
  }
  return result;
}
