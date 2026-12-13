"use client";

import { useEffect, useRef, useState } from "react";
import {
  Map as MapLibreMap,
  NavigationControl,
  type GeoJSONSource,
  type Map as MapLibreMapType,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  closeProjectPolygon,
  type ProjectCoordinate,
} from "@/lib/project-geofence";
import type { ProjectPolygon } from "@/lib/models/project";

const MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";
const DEFAULT_CENTER: ProjectCoordinate = [-98.5795, 39.8283];

type GeofenceGeometry =
  | { type: "Polygon"; coordinates: ProjectCoordinate[][] }
  | { type: "LineString"; coordinates: ProjectCoordinate[] }
  | { type: "Point"; coordinates: ProjectCoordinate };

interface GeofenceFeature {
  type: "Feature";
  geometry: GeofenceGeometry;
  properties: Record<string, string>;
}

interface GeofenceFeatureCollection {
  type: "FeatureCollection";
  features: GeofenceFeature[];
}

function createDrawingData(
  vertices: readonly ProjectCoordinate[],
): GeofenceFeatureCollection {
  const features: GeofenceFeature[] = [];
  const polygon = closeProjectPolygon(vertices);
  if (polygon) {
    features.push({
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: polygon.coordinates,
      },
      properties: { kind: "perimeter" },
    });
  } else if (vertices.length >= 2) {
    features.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: [...vertices] },
      properties: { kind: "perimeter" },
    });
  }

  for (const [index, vertex] of vertices.entries()) {
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: vertex },
      properties: { index: String(index + 1) },
    });
  }

  return { type: "FeatureCollection", features };
}

function getVertices(polygon: ProjectPolygon | null): ProjectCoordinate[] {
  return (
    polygon?.coordinates[0]
      .slice(0, -1)
      .map(
        ([longitude, latitude]): ProjectCoordinate => [longitude, latitude],
      ) ?? []
  );
}

export function ProjectGeofenceEditor({
  polygon,
  onPolygonChange,
}: {
  polygon: ProjectPolygon | null;
  onPolygonChange: (polygon: ProjectPolygon | null) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMapType | null>(null);
  const verticesRef = useRef<ProjectCoordinate[]>(getVertices(polygon));
  const onPolygonChangeRef = useRef(onPolygonChange);
  const [vertices, setVertices] = useState<ProjectCoordinate[]>(
    () => getVertices(polygon),
  );
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    onPolygonChangeRef.current = onPolygonChange;
  }, [onPolygonChange]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const styles = getComputedStyle(container);
    const perimeterColor = styles.getPropertyValue("--chart-actual").trim();
    const vertexColor = styles.getPropertyValue("--primary").trim();
    if (!perimeterColor || !vertexColor) {
      throw new Error("Map color tokens are not configured.");
    }

    const map = new MapLibreMap({
      container,
      style: MAP_STYLE,
      center: DEFAULT_CENTER,
      zoom: 3.3,
    });
    map.addControl(new NavigationControl(), "top-right");
    map.on("load", () => {
      map.addSource("project-geofence", {
        type: "geojson",
        data: createDrawingData(verticesRef.current),
      });
      map.addLayer({
        id: "project-geofence-fill",
        type: "fill",
        source: "project-geofence",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": perimeterColor, "fill-opacity": 0.16 },
      });
      map.addLayer({
        id: "project-geofence-outline",
        type: "line",
        source: "project-geofence",
        paint: { "line-color": perimeterColor, "line-width": 3 },
      });
      map.addLayer({
        id: "project-geofence-vertices",
        type: "circle",
        source: "project-geofence",
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": 5,
          "circle-color": vertexColor,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });
      setMapReady(true);
    });
    const addVertex = (event: { lngLat: { lng: number; lat: number } }) => {
      const nextVertex: ProjectCoordinate = [event.lngLat.lng, event.lngLat.lat];
      const next = [...verticesRef.current, nextVertex];
      verticesRef.current = next;
      setVertices(next);
      onPolygonChangeRef.current(closeProjectPolygon(next));
    };
    map.on("click", addVertex);
    mapRef.current = map;

    return () => {
      map.off("click", addVertex);
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  useEffect(() => {
    const source = mapRef.current?.getSource("project-geofence");
    if (source?.type === "geojson") {
      (source as GeoJSONSource).setData(createDrawingData(vertices));
    }
  }, [vertices]);

  function setNextVertices(next: ProjectCoordinate[]): void {
    verticesRef.current = next;
    setVertices(next);
    onPolygonChange(closeProjectPolygon(next));
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Project perimeter</h3>
          <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
            Click the map to add at least three boundary points. Use a
            recognizable jobsite location, then review the closed outline.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            className="rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50"
            onClick={() => setNextVertices(vertices.slice(0, -1))}
            disabled={vertices.length === 0}
          >
            Undo point
          </button>
          <button
            type="button"
            className="rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50"
            onClick={() => setNextVertices([])}
            disabled={vertices.length === 0}
          >
            Clear perimeter
          </button>
        </div>
      </div>
      <div className="mapcn-map relative h-80 overflow-hidden rounded-lg border border-border bg-muted">
        <div
          ref={containerRef}
          className="absolute inset-0"
          role="region"
          aria-label="Project perimeter drawing map"
        />
        {!mapReady ? (
          <div
            className="pointer-events-none absolute inset-0 grid place-items-center bg-muted/50"
            role="status"
            aria-live="polite"
          >
            <span className="rounded-md bg-card px-3 py-2 text-xs text-muted-foreground">
              Loading OpenFreeMap…
            </span>
          </div>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {vertices.length} boundary point{vertices.length === 1 ? "" : "s"}{" "}
        {closeProjectPolygon(vertices)
          ? "· perimeter ready"
          : "· add at least three distinct points"}
      </p>
    </section>
  );
}
