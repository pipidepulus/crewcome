import { expect, test } from "vitest";
import {
  calculatePerimeterAreaKm2,
  isPointInsideZone,
  calculateDistanceKm,
} from "../src/lib/map-logic";

test("calculatePerimeterAreaKm2 returns positive area for the demo site polygon", () => {
  const area = calculatePerimeterAreaKm2();
  expect(typeof area).toBe("number");
  expect(area).toBeGreaterThan(0);
});

test("isPointInsideZone returns true for a point inside the slab zone", () => {
  const inside = isPointInsideZone(
    "zone-slab",
    -95.505224,
    29.840375,
  );
  expect(inside).toBe(true);
});

test("isPointInsideZone returns false for a point far outside the slab zone", () => {
  const outside = isPointInsideZone(
    "zone-slab",
    -95.160000,
    29.740000,
  );
  expect(outside).toBe(false);
});

test("calculateDistanceKm returns positive distance between two distinct points", () => {
  const distance = calculateDistanceKm(
    -95.505224,
    29.840375,
    -95.504909,
    29.840650,
  );
  expect(typeof distance).toBe("number");
  expect(distance).toBeGreaterThan(0);
});

test("calculateDistanceKm returns zero for the same point", () => {
  const distance = calculateDistanceKm(
    -95.505224,
    29.840375,
    -95.505224,
    29.840375,
  );
  expect(distance).toBe(0);
});
