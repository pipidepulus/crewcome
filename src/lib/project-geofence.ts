import type { ProjectPolygon } from "./models/project";

export type ProjectCoordinate = [longitude: number, latitude: number];

export interface ProjectGeofencePolygon extends ProjectPolygon {
  coordinates: ProjectCoordinate[][];
}

export function getProjectPolygonBounds(
  polygon: ProjectPolygon,
): [ProjectCoordinate, ProjectCoordinate] | null {
  const outerRing = polygon.coordinates[0];
  if (!outerRing || outerRing.length < 2) return null;

  const points = outerRing.slice(0, -1);
  if (points.length === 0) return null;

  let west = Number.POSITIVE_INFINITY;
  let south = Number.POSITIVE_INFINITY;
  let east = Number.NEGATIVE_INFINITY;
  let north = Number.NEGATIVE_INFINITY;

  for (const [longitude, latitude] of points) {
    west = Math.min(west, longitude);
    south = Math.min(south, latitude);
    east = Math.max(east, longitude);
    north = Math.max(north, latitude);
  }

  return [
    [west, south],
    [east, north],
  ];
}

export function closeProjectPolygon(
  vertices: readonly ProjectCoordinate[],
): ProjectGeofencePolygon | null {
  const distinctVertices = new Set(
    vertices.map(([longitude, latitude]) => `${longitude},${latitude}`),
  );
  if (distinctVertices.size < 3) return null;

  const ring = vertices.map(
    ([longitude, latitude]): ProjectCoordinate => [longitude, latitude],
  );
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([first[0], first[1]]);
  }

  return { type: "Polygon", coordinates: [ring] };
}
