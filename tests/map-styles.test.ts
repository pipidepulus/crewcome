import { describe, expect, it } from "vitest";
import { MAP_STYLES } from "../src/lib/map-styles";

describe("MapLibre base map styles", () => {
  it("uses OpenFreeMap for the street map", () => {
    expect(MAP_STYLES.map).toBe("https://tiles.openfreemap.org/styles/liberty");
  });

  it("uses attributed Esri imagery tiles for satellite mode", () => {
    expect(MAP_STYLES.satellite).toMatchObject({
      version: 8,
      glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
      sources: {
        "esri-world-imagery": {
          type: "raster",
          tiles: [
            "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
          ],
          tileSize: 256,
          maxzoom: 19,
          attribution: "Tiles © Esri",
        },
      },
      layers: [
        {
          id: "esri-world-imagery",
          type: "raster",
          source: "esri-world-imagery",
        },
      ],
    });
  });
});
