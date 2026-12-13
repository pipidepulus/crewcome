import { describe, expect, it } from "vitest";

import { closeProjectPolygon } from "../src/lib/project-geofence";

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
});
