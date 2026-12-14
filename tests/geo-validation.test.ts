import { expect, test } from "vitest";
import { validateGpsSubmission } from "../src/lib/geo-validation";

const SLAB_ZONE: GeoJSON.Polygon = {
  type: "Polygon",
  coordinates: [
    [
      [-95.50553911, 29.84010003],
      [-95.50490889, 29.84010003],
      [-95.50490889, 29.84064997],
      [-95.50553911, 29.84064997],
      [-95.50553911, 29.84010003],
    ],
  ],
};

test("validateGpsSubmission returns VERIFIED_IN_ZONE for accurate point inside zone", () => {
  const result = validateGpsSubmission({
    lng: -95.505224,
    lat: 29.840375,
    accuracyMeters: 10,
    zonePolygon: SLAB_ZONE,
    thresholdMeters: 50,
  });
  expect(result.status).toBe("VERIFIED_IN_ZONE");
  expect(result.flags).toEqual([]);
});

test("validateGpsSubmission flags LOW_GPS_ACCURACY when accuracy exceeds threshold", () => {
  const result = validateGpsSubmission({
    lng: -95.505224,
    lat: 29.840375,
    accuracyMeters: 78,
    zonePolygon: SLAB_ZONE,
    thresholdMeters: 50,
  });
  expect(result.flags).toContain("LOW_GPS_ACCURACY");
});

test("validateGpsSubmission flags OUTSIDE_PERIMETER when point is outside zone", () => {
  const result = validateGpsSubmission({
    lng: -95.506357,
    lat: 29.840375,
    accuracyMeters: 10,
    zonePolygon: SLAB_ZONE,
    thresholdMeters: 50,
  });
  expect(result.flags).toContain("OUTSIDE_PERIMETER");
});

test("validateGpsSubmission flags both conditions when both apply", () => {
  const result = validateGpsSubmission({
    lng: -95.506357,
    lat: 29.840375,
    accuracyMeters: 78,
    zonePolygon: SLAB_ZONE,
    thresholdMeters: 50,
  });
  expect(result.flags).toContain("LOW_GPS_ACCURACY");
  expect(result.flags).toContain("OUTSIDE_PERIMETER");
});

test("validateGpsSubmission preserves raw values in result", () => {
  const capturedAt = new Date("2026-11-05T08:00:00.000Z");
  const result = validateGpsSubmission({
    lng: -95.505224,
    lat: 29.840375,
    accuracyMeters: 10,
    deviceCapturedAt: capturedAt,
    zonePolygon: SLAB_ZONE,
    thresholdMeters: 50,
  });
  expect(result.lng).toBe(-95.505224);
  expect(result.lat).toBe(29.840375);
  expect(result.accuracyMeters).toBe(10);
  expect(result.deviceCapturedAt).toEqual(capturedAt);
});
