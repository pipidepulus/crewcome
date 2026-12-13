import type { ProjectPolygon } from "./models/project";

export type ProjectCoordinate = [longitude: number, latitude: number];

export interface ProjectGeofencePolygon extends ProjectPolygon {
  coordinates: ProjectCoordinate[][];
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
