import { booleanPointInPolygon } from "@turf/turf";

export type GpsStatus = "VERIFIED_IN_ZONE" | "LOW_GPS_ACCURACY" | "OUTSIDE_PERIMETER";
export type GpsFlag = "LOW_GPS_ACCURACY" | "OUTSIDE_PERIMETER";

export interface GpsValidationInput {
  lng: number;
  lat: number;
  accuracyMeters: number;
  deviceCapturedAt?: Date;
  zonePolygon: GeoJSON.Polygon;
  thresholdMeters: number;
}

export interface GpsValidationResult {
  status: GpsStatus;
  flags: GpsFlag[];
  lng: number;
  lat: number;
  accuracyMeters: number;
  deviceCapturedAt: Date;
  matchedZoneId?: string;
}

/**
 * Returns true when the accuracy exceeds the project threshold.
 * Does not block: only flags for review.
 */
export function isLowAccuracy(accuracyMeters: number, thresholdMeters: number): boolean {
  if (!Number.isFinite(accuracyMeters) || accuracyMeters < 0) {
    throw new RangeError("accuracyMeters must be a non-negative number");
  }
  if (!Number.isFinite(thresholdMeters) || thresholdMeters <= 0) {
    throw new RangeError("thresholdMeters must be a positive number");
  }
  return accuracyMeters > thresholdMeters;
}

/**
 * Returns true when the lng/lat point lies inside the GeoJSON polygon.
 */
export function isPointInsideZone(
  lng: number,
  lat: number,
  zonePolygon: GeoJSON.Polygon,
): boolean {
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
    throw new RangeError("lng and lat must be finite numbers");
  }
  return booleanPointInPolygon(
    { type: "Point", coordinates: [lng, lat] },
    zonePolygon,
  );
}

/**
 * Validates an on-demand GPS submission against a project zone and accuracy
 * threshold. Never blocks submission: flags low accuracy and/or outside
 * perimeter for review. Raw values are preserved in the result.
 */
export function validateGpsSubmission(input: GpsValidationInput): GpsValidationResult {
  const { lng, lat, accuracyMeters, deviceCapturedAt, zonePolygon, thresholdMeters } = input;

  if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
    throw new RangeError("lng and lat must be finite numbers");
  }
  if (!Number.isFinite(accuracyMeters) || accuracyMeters < 0) {
    throw new RangeError("accuracyMeters must be a non-negative number");
  }
  if (!Number.isFinite(thresholdMeters) || thresholdMeters <= 0) {
    throw new RangeError("thresholdMeters must be a positive number");
  }

  const flags: GpsFlag[] = [];

  if (isLowAccuracy(accuracyMeters, thresholdMeters)) {
    flags.push("LOW_GPS_ACCURACY");
  }

  if (!isPointInsideZone(lng, lat, zonePolygon)) {
    flags.push("OUTSIDE_PERIMETER");
  }

  // Status prioritizes low accuracy, then outside perimeter, then verified.
  let status: GpsStatus = "VERIFIED_IN_ZONE";
  if (flags.includes("LOW_GPS_ACCURACY")) {
    status = "LOW_GPS_ACCURACY";
  } else if (flags.includes("OUTSIDE_PERIMETER")) {
    status = "OUTSIDE_PERIMETER";
  }

  return {
    status,
    flags,
    lng,
    lat,
    accuracyMeters,
    deviceCapturedAt: deviceCapturedAt ?? new Date(),
  };
}
