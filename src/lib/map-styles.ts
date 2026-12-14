import type { StyleSpecification } from "maplibre-gl";

export type MapStyleMode = "map" | "satellite";

export const MAP_STYLES: Record<MapStyleMode, string | StyleSpecification> = {
  map: "https://tiles.openfreemap.org/styles/liberty",
  satellite: {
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
  },
};
