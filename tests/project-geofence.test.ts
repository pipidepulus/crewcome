import { describe, expect, it } from "vitest";

import {
  closeProjectPolygon,
  getProjectPolygonBounds,
} from "../src/lib/project-geofence";

describe("project geofence geometry", () => {
  it("returns no polygon until three distinct vertices are available", () => {
    expect(
      closeProjectPolygon([
        [-87.63, 41.88],
        [-87.62, 41.88],
      ]),
    ).toBeNull();
  });

  it("closes a three-vertex perimeter without changing its order", () => {
    expect(
      closeProjectPolygon([
        [-87.63, 41.88],
        [-87.62, 41.88],
        [-87.62, 41.89],
      ]),
    ).toEqual({
      type: "Polygon",
      coordinates: [
        [
          [-87.63, 41.88],
          [-87.62, 41.88],
          [-87.62, 41.89],
          [-87.63, 41.88],
        ],
      ],
    });
  });

  it("calculates map bounds from the saved perimeter's outer ring", () => {
    expect(
      getProjectPolygonBounds({
        type: "Polygon",
        coordinates: [
          [
            [-87.63, 41.88],
            [-87.62, 41.88],
            [-87.62, 41.89],
            [-87.63, 41.88],
          ],
        ],
      }),
    ).toEqual([
      [-87.63, 41.88],
      [-87.62, 41.89],
    ]);
  });

  it("includes the full off-center saved perimeter in initial map bounds", () => {
    const savedPerimeter = {
      type: "Polygon" as const,
      coordinates: [
        [
          [-122.45, 37.76],
          [-122.40, 37.76],
          [-122.40, 37.80],
          [-122.42, 37.82],
          [-122.45, 37.76],
        ],
      ],
    };

    expect(getProjectPolygonBounds(savedPerimeter)).toEqual([
      [-122.45, 37.76],
      [-122.40, 37.82],
    ]);
  });
});
