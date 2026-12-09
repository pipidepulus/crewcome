import { area, booleanPointInPolygon, distance } from "@turf/turf";
import { syntheticDemo } from "./synthetic-demo";

type ZoneId = (typeof syntheticDemo.map.features)[number]["properties"]["id"];

const perimeterFeature = syntheticDemo.map.features.find(
  (f) => f.properties.id === "site-perimeter",
);
const zoneById = new Map(
  syntheticDemo.map.features.map((f) => [f.properties.id, f]),
);

/**
 * Returns the area of the demo site perimeter polygon in square kilometres.
 */
export function calculatePerimeterAreaKm2(): number {
  if (!perimeterFeature) throw new Error("Site perimeter feature is missing");
  return area(perimeterFeature) / 1_000_000;
}

/**
 * Returns true when the given lng/lat point lies inside the named demo zone.
 */
export function isPointInsideZone(
  zoneId: string,
  lng: number,
  lat: number,
): boolean {
  const zone = zoneById.get(zoneId as ZoneId);
  if (!zone) throw new Error(`Unknown demo zone: ${zoneId}`);
  return booleanPointInPolygon(
    { type: "Point", coordinates: [lng, lat] },
    zone,
  );
}

/**
 * Returns the distance in kilometres between two lng/lat points.
 */
export function calculateDistanceKm(
  lng1: number,
  lat1: number,
  lng2: number,
  lat2: number,
): number {
  return distance(
    { type: "Point", coordinates: [lng1, lat1] },
    { type: "Point", coordinates: [lng2, lat2] },
    { units: "kilometers" },
  );
}
