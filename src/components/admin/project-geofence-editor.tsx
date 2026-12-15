"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import {
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  ScaleControl,
  setWorkerUrl,
  type GeoJSONSource,
  type Map as MapLibreMapType,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { ensureMapLibreWorker } from "@/lib/maplibre-worker";
import {
  getMapErrorMessage,
  installOpenFreeMapOfficeIconFallback,
  observeMapResize,
} from "@/lib/maplibre-runtime";
import { MAP_STYLES, type MapStyleMode } from "@/lib/map-styles";
import { MapStatusOverlay } from "@/components/map-status-overlay";
import { MapStyleControl } from "@/components/map-style-control";
import {
  closeProjectPolygon,
  type ProjectCoordinate,
} from "@/lib/project-geofence";
import type { ProjectPolygon } from "@/lib/models/project";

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

interface ReferenceLocation {
  latitude: number;
  longitude: number;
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
  referenceLocation,
  onLocateOnMap,
  isLocating,
}: {
  polygon: ProjectPolygon | null;
  onPolygonChange: (polygon: ProjectPolygon | null) => void;
  referenceLocation: ReferenceLocation | null;
  onLocateOnMap: () => void;
  isLocating: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMapType | null>(null);
  const referenceMarkerRef = useRef<Marker | null>(null);
  const mapStyleRef = useRef<MapStyleMode>("map");
  const verticesRef = useRef<ProjectCoordinate[]>(getVertices(polygon));
  const onPolygonChangeRef = useRef(onPolygonChange);
  const [vertices, setVertices] = useState<ProjectCoordinate[]>(
    () => getVertices(polygon),
  );
  const [mapStyle, setMapStyle] = useState<MapStyleMode>("map");
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  const changeMapStyle = (nextStyle: MapStyleMode) => {
    if (mapStyleRef.current === nextStyle) return;
    mapStyleRef.current = nextStyle;
    setMapStyle(nextStyle);
    mapRef.current?.setStyle(MAP_STYLES[nextStyle], { diff: false });
  };

  useEffect(() => {
    onPolygonChangeRef.current = onPolygonChange;
  }, [onPolygonChange]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;
    setMapReady(false);
    setMapError(null);

    const styles = getComputedStyle(container);
    const perimeterColor = styles.getPropertyValue("--chart-actual").trim();
    const vertexColor = styles.getPropertyValue("--primary").trim();
    if (!perimeterColor || !vertexColor) {
      startTransition(() => setMapError("Map color tokens are not configured."));
      return;
    }

    ensureMapLibreWorker(setWorkerUrl);
    let map: MapLibreMapType;
    try {
      map = new MapLibreMap({
        container,
        style: MAP_STYLES[mapStyleRef.current],
        center: DEFAULT_CENTER,
        zoom: 3.3,
        trackResize: false,
      });
    } catch (error) {
      const message = getMapErrorMessage(error);
      startTransition(() => setMapError(message));
      return;
    }
    mapRef.current = map;
    const stopObservingResize = observeMapResize(map, container);
    installOpenFreeMapOfficeIconFallback(map);
    let disposed = false;
    map.on("error", ({ error }) => {
      if (!disposed) setMapError(getMapErrorMessage(error));
    });
    map.addControl(
      new NavigationControl({ showCompass: true, showZoom: true }),
      "top-right",
    );
    map.addControl(new ScaleControl({ unit: "imperial" }), "bottom-left");
    const addMapLayers = () => {
      if (disposed) return;
      if (!map.getSource("project-geofence")) {
        map.addSource("project-geofence", {
          type: "geojson",
          data: createDrawingData(verticesRef.current),
        });
      }
      if (!map.getLayer("project-geofence-fill")) {
        map.addLayer({
          id: "project-geofence-fill",
          type: "fill",
          source: "project-geofence",
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: { "fill-color": perimeterColor, "fill-opacity": 0.16 },
        });
      }
      if (!map.getLayer("project-geofence-outline")) {
        map.addLayer({
          id: "project-geofence-outline",
          type: "line",
          source: "project-geofence",
          paint: { "line-color": perimeterColor, "line-width": 3 },
        });
      }
      if (!map.getLayer("project-geofence-vertices")) {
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
      }
    };
    map.on("style.load", addMapLayers);
    map.on("load", () => {
      if (disposed) return;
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

    return () => {
      disposed = true;
      map.off("click", addVertex);
      stopObservingResize();
      referenceMarkerRef.current?.remove();
      referenceMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !referenceLocation) return;

    const center: ProjectCoordinate = [
      referenceLocation.longitude,
      referenceLocation.latitude,
    ];
    map.flyTo({ center, zoom: 17, essential: true });

    const marker =
      referenceMarkerRef.current ?? new Marker({ color: "#dc2626" });
    marker.setLngLat(center).addTo(map);
    referenceMarkerRef.current = marker;
  }, [referenceLocation]);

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
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50"
            onClick={onLocateOnMap}
            disabled={isLocating}
          >
            {isLocating ? "Locating..." : "Locate on map"}
          </button>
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
        <div className="absolute inset-0">
          <div
            ref={containerRef}
            style={{ width: "100%", height: "100%" }}
            role="region"
            aria-label="Project perimeter drawing map"
          />
        </div>
        <MapStatusOverlay
          isReady={mapReady}
          error={mapError}
          loadingMessage="Loading OpenFreeMap…"
        />
        <MapStyleControl value={mapStyle} onChange={changeMapStyle} />
      </div>
      <p className="text-xs text-muted-foreground">
        Map data ©{" "}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2"
        >
          OpenStreetMap contributors
        </a>
        . Satellite imagery © Esri.
      </p>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {vertices.length} boundary point{vertices.length === 1 ? "" : "s"}{" "}
        {closeProjectPolygon(vertices)
          ? "· perimeter ready"
          : "· add at least three distinct points"}
      </p>
    </section>
  );
}
