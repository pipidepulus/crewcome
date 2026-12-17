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
  getProjectPolygonBounds,
  type ProjectCoordinate,
} from "@/lib/project-geofence";
import type { ProjectPolygon } from "@/lib/models/project";

const DEFAULT_CENTER: ProjectCoordinate = [-98.5795, 39.8283];

type GeofenceGeometry =
  | ProjectPolygon
  | { type: "LineString"; coordinates: ProjectCoordinate[] }
  | { type: "Point"; coordinates: ProjectCoordinate };

export interface ProjectGeofenceSubZone {
  zoneId: string;
  name: string;
  geometry: ProjectPolygon;
}

type DrawingTarget =
  | { kind: "perimeter" }
  | { kind: "subZone"; zoneId: string | null };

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
  polygon: ProjectPolygon | null,
  subZones: readonly ProjectGeofenceSubZone[],
  drawingTarget: DrawingTarget | null,
  vertices: readonly ProjectCoordinate[],
  subZoneName: string,
): GeofenceFeatureCollection {
  const features: GeofenceFeature[] = [];

  if (drawingTarget?.kind === "perimeter") {
    const drawingPolygon = closeProjectPolygon(vertices);
    if (drawingPolygon) {
      features.push({
        type: "Feature",
        geometry: drawingPolygon,
        properties: { kind: "perimeter" },
      });
    } else if (vertices.length >= 2) {
      features.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: [...vertices] },
        properties: { kind: "perimeterDraft" },
      });
    }
  } else if (polygon) {
    features.push({
      type: "Feature",
      geometry: polygon,
      properties: { kind: "perimeter" },
    });
  }

  for (const subZone of subZones) {
    if (
      drawingTarget?.kind === "subZone" &&
      drawingTarget.zoneId === subZone.zoneId
    ) {
      continue;
    }
    features.push({
      type: "Feature",
      geometry: subZone.geometry,
      properties: {
        kind: "subZone",
        zoneId: subZone.zoneId,
        name: subZone.name,
      },
    });
  }

  if (drawingTarget?.kind === "subZone") {
    const drawingPolygon = closeProjectPolygon(vertices);
    if (drawingPolygon) {
      features.push({
        type: "Feature",
        geometry: drawingPolygon,
        properties: {
          kind: "subZone",
          zoneId: drawingTarget.zoneId ?? "draft",
          name: subZoneName.trim() || "New sub-zone",
        },
      });
    } else if (vertices.length >= 2) {
      features.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: [...vertices] },
        properties: { kind: "subZoneDraft" },
      });
    }
  }

  if (drawingTarget) {
    for (const [index, vertex] of vertices.entries()) {
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: vertex },
        properties: { kind: "vertex", index: String(index + 1) },
      });
    }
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

function fitMapToPerimeter(
  map: MapLibreMapType,
  polygon: ProjectPolygon,
): void {
  const bounds = getProjectPolygonBounds(polygon);
  if (!bounds) return;

  const [[west, south], [east, north]] = bounds;
  if (west === east || south === north) {
    map.jumpTo({
      center: [(west + east) / 2, (south + north) / 2],
      zoom: 16,
    });
    return;
  }

  map.fitBounds(bounds, { padding: 48, maxZoom: 17, duration: 0 });
}

export function ProjectGeofenceEditor({
  polygon,
  subZones,
  onPolygonChange,
  onSubZonesChange,
  referenceLocation,
  onLocateOnMap,
  isLocating,
  isActive,
  onEditingChange,
}: {
  polygon: ProjectPolygon | null;
  subZones: readonly ProjectGeofenceSubZone[];
  onPolygonChange: (polygon: ProjectPolygon | null) => void;
  onSubZonesChange: (subZones: ProjectGeofenceSubZone[]) => void;
  referenceLocation: ReferenceLocation | null;
  onLocateOnMap: () => void;
  isLocating: boolean;
  isActive: boolean;
  onEditingChange: (isEditing: boolean) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMapType | null>(null);
  const mapLoadedRef = useRef(false);
  const isActiveRef = useRef(isActive);
  const polygonRef = useRef(polygon);
  const subZonesRef = useRef(subZones);
  const referenceMarkerRef = useRef<Marker | null>(null);
  const mapStyleRef = useRef<MapStyleMode>("map");
  const onSubZonesChangeRef = useRef(onSubZonesChange);
  const onEditingChangeRef = useRef(onEditingChange);
  const initialDrawingTarget: DrawingTarget | null = polygon
    ? null
    : { kind: "perimeter" };
  const originalPerimeterRef = useRef(polygon);
  const verticesRef = useRef<ProjectCoordinate[]>(getVertices(polygon));
  const drawingTargetRef = useRef<DrawingTarget | null>(initialDrawingTarget);
  const subZoneNameRef = useRef("");
  const onPolygonChangeRef = useRef(onPolygonChange);
  const [vertices, setVertices] = useState<ProjectCoordinate[]>(
    () => getVertices(polygon),
  );
  const [drawingTarget, setDrawingTarget] = useState<DrawingTarget | null>(
    initialDrawingTarget,
  );
  const [subZoneName, setSubZoneName] = useState("");
  const [mapStyle, setMapStyle] = useState<MapStyleMode>("map");
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);

  const changeMapStyle = (nextStyle: MapStyleMode) => {
    if (mapStyleRef.current === nextStyle) return;
    mapStyleRef.current = nextStyle;
    setMapStyle(nextStyle);
    mapRef.current?.setStyle(MAP_STYLES[nextStyle], { diff: false });
  };

  function updateDrawingTarget(nextTarget: DrawingTarget | null): void {
    drawingTargetRef.current = nextTarget;
    setDrawingTarget(nextTarget);
  }

  function updateVertices(nextVertices: ProjectCoordinate[]): void {
    verticesRef.current = nextVertices;
    setVertices(nextVertices);
  }

  function updateSubZoneName(nextName: string): void {
    subZoneNameRef.current = nextName;
    setSubZoneName(nextName);
  }

  useEffect(() => {
    onPolygonChangeRef.current = onPolygonChange;
    onSubZonesChangeRef.current = onSubZonesChange;
    onEditingChangeRef.current = onEditingChange;
    isActiveRef.current = isActive;
  }, [
    isActive,
    onEditingChange,
    onPolygonChange,
    onSubZonesChange,
  ]);

  useEffect(() => {
    polygonRef.current = polygon;
    subZonesRef.current = subZones;
  }, [polygon, subZones]);

  useEffect(() => {
    onEditingChangeRef.current(drawingTarget !== null);
  }, [drawingTarget]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;
    setMapReady(false);
    setMapError(null);

    const styles = getComputedStyle(container);
    const perimeterColor = styles.getPropertyValue("--chart-actual").trim();
    const subZoneColor = styles.getPropertyValue("--chart-planned").trim();
    const vertexColor = styles.getPropertyValue("--primary").trim();
    if (!perimeterColor || !subZoneColor || !vertexColor) {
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
          data: createDrawingData(
            polygonRef.current,
            subZonesRef.current,
            drawingTargetRef.current,
            verticesRef.current,
            subZoneNameRef.current,
          ),
        });
      }
      if (!map.getLayer("project-geofence-perimeter-fill")) {
        map.addLayer({
          id: "project-geofence-perimeter-fill",
          type: "fill",
          source: "project-geofence",
          filter: ["==", ["get", "kind"], "perimeter"],
          paint: { "fill-color": perimeterColor, "fill-opacity": 0.16 },
        });
      }
      if (!map.getLayer("project-geofence-subzone-fill")) {
        map.addLayer({
          id: "project-geofence-subzone-fill",
          type: "fill",
          source: "project-geofence",
          filter: ["==", ["get", "kind"], "subZone"],
          paint: { "fill-color": subZoneColor, "fill-opacity": 0.22 },
        });
      }
      if (!map.getLayer("project-geofence-perimeter-outline")) {
        map.addLayer({
          id: "project-geofence-perimeter-outline",
          type: "line",
          source: "project-geofence",
          filter: ["==", ["get", "kind"], "perimeter"],
          paint: { "line-color": perimeterColor, "line-width": 3 },
        });
      }
      if (!map.getLayer("project-geofence-subzone-outline")) {
        map.addLayer({
          id: "project-geofence-subzone-outline",
          type: "line",
          source: "project-geofence",
          filter: ["==", ["get", "kind"], "subZone"],
          paint: {
            "line-color": subZoneColor,
            "line-width": 2,
            "line-dasharray": [2, 1],
          },
        });
      }
      if (!map.getLayer("project-geofence-subzone-labels")) {
        map.addLayer({
          id: "project-geofence-subzone-labels",
          type: "symbol",
          source: "project-geofence",
          filter: ["==", ["get", "kind"], "subZone"],
          layout: {
            "text-field": ["get", "name"],
            "text-size": 12,
            "text-allow-overlap": false,
          },
          paint: {
            "text-color": subZoneColor,
            "text-halo-color": "#ffffff",
            "text-halo-width": 1.5,
          },
        });
      }
      if (!map.getLayer("project-geofence-draft-line")) {
        map.addLayer({
          id: "project-geofence-draft-line",
          type: "line",
          source: "project-geofence",
          filter: [
            "any",
            ["==", ["get", "kind"], "perimeterDraft"],
            ["==", ["get", "kind"], "subZoneDraft"],
          ],
          paint: {
            "line-color": [
              "match",
              ["get", "kind"],
              "subZoneDraft",
              subZoneColor,
              perimeterColor,
            ],
            "line-width": 3,
            "line-dasharray": [2, 1],
          },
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
      mapLoadedRef.current = true;
      setMapReady(true);
      if (isActiveRef.current && polygonRef.current) {
        fitMapToPerimeter(map, polygonRef.current);
      }
    });
    const addVertex = (event: { lngLat: { lng: number; lat: number } }) => {
      if (!drawingTargetRef.current) return;
      const nextVertex: ProjectCoordinate = [event.lngLat.lng, event.lngLat.lat];
      const next = [...verticesRef.current, nextVertex];
      updateVertices(next);
    };
    map.on("click", addVertex);

    return () => {
      disposed = true;
      map.off("click", addVertex);
      stopObservingResize();
      mapLoadedRef.current = false;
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
    if (!isActive) return;
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current) return;

    const frame = requestAnimationFrame(() => {
      map.resize();
      if (polygon) fitMapToPerimeter(map, polygon);
    });
    return () => cancelAnimationFrame(frame);
  }, [isActive, polygon]);

  useEffect(() => {
    const source = mapRef.current?.getSource("project-geofence");
    if (source?.type === "geojson") {
      (source as GeoJSONSource).setData(
        createDrawingData(polygon, subZones, drawingTarget, vertices, subZoneName),
      );
    }
  }, [drawingTarget, polygon, subZoneName, subZones, vertices]);

  function startPerimeterEditing(): void {
    originalPerimeterRef.current = polygonRef.current;
    updateVertices(getVertices(polygonRef.current));
    setEditorError(null);
    updateDrawingTarget({ kind: "perimeter" });
  }

  function finishPerimeter(): void {
    if (drawingTargetRef.current?.kind !== "perimeter") return;

    const closedPolygon = closeProjectPolygon(verticesRef.current);
    if (!closedPolygon) {
      setEditorError("Add at least three distinct points to finish the perimeter.");
      return;
    }

    const originalPolygon = originalPerimeterRef.current;
    const originalVertices = getVertices(originalPolygon);
    const unchanged =
      originalPolygon !== null &&
      originalVertices.length === verticesRef.current.length &&
      originalVertices.every(
        ([longitude, latitude], index) =>
          verticesRef.current[index]?.[0] === longitude &&
          verticesRef.current[index]?.[1] === latitude,
      );
    onPolygonChangeRef.current(unchanged ? originalPolygon : closedPolygon);
    updateDrawingTarget(null);
    setEditorError(null);
  }

  function startNewSubZone(): void {
    const name = subZoneNameRef.current.trim();
    if (!name) {
      setEditorError("Enter a sub-zone name before drawing it.");
      return;
    }
    if (drawingTargetRef.current) return;

    updateVertices([]);
    setEditorError(null);
    updateDrawingTarget({ kind: "subZone", zoneId: null });
  }

  function startSubZoneEditing(subZone: ProjectGeofenceSubZone): void {
    if (drawingTargetRef.current) return;

    updateSubZoneName(subZone.name);
    updateVertices(getVertices(subZone.geometry));
    setEditorError(null);
    updateDrawingTarget({ kind: "subZone", zoneId: subZone.zoneId });
  }

  function finishSubZone(): void {
    const target = drawingTargetRef.current;
    if (target?.kind !== "subZone") return;

    const name = subZoneNameRef.current.trim();
    if (!name) {
      setEditorError("Enter a sub-zone name before saving it.");
      return;
    }
    const geometry = closeProjectPolygon(verticesRef.current);
    if (!geometry) {
      setEditorError("Add at least three distinct points to finish the sub-zone.");
      return;
    }
    if (
      target.zoneId &&
      !subZonesRef.current.some(({ zoneId }) => zoneId === target.zoneId)
    ) {
      setEditorError("This sub-zone is no longer available. Refresh and try again.");
      return;
    }

    let zoneId = target.zoneId;
    if (!zoneId) {
      const newZoneId = globalThis.crypto?.randomUUID?.();
      if (!newZoneId) {
        setEditorError("This browser cannot create a stable sub-zone ID.");
        return;
      }
      zoneId = newZoneId;
    }

    const nextSubZones = target.zoneId
      ? subZonesRef.current.map((subZone) =>
          subZone.zoneId === target.zoneId
            ? { ...subZone, name, geometry }
            : subZone,
        )
      : [...subZonesRef.current, { zoneId, name, geometry }];
    onSubZonesChangeRef.current(nextSubZones);
    updateSubZoneName("");
    updateDrawingTarget(null);
    setEditorError(null);
  }

  function cancelDrawing(): void {
    const target = drawingTargetRef.current;
    if (target?.kind === "perimeter") {
      updateVertices(getVertices(originalPerimeterRef.current));
    } else if (target?.kind === "subZone") {
      updateSubZoneName(
        target.zoneId
          ? subZonesRef.current.find(
              ({ zoneId }) => zoneId === target.zoneId,
            )?.name ?? ""
          : "",
      );
    }
    updateDrawingTarget(null);
    setEditorError(null);
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Project perimeter</h3>
          <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
            The saved boundary opens at its project location. Drag to navigate;
            map clicks add points only while editing.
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
          {drawingTarget === null ? (
            <button
              type="button"
              className="rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted"
              onClick={startPerimeterEditing}
            >
              {polygon ? "Edit perimeter" : "Draw perimeter"}
            </button>
          ) : drawingTarget.kind === "perimeter" ? (
            <>
              <button
                type="button"
                className="rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50"
                onClick={finishPerimeter}
                disabled={!closeProjectPolygon(vertices)}
              >
                Finish perimeter
              </button>
              <button
                type="button"
                className="rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50"
                onClick={cancelDrawing}
              >
                Cancel
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50"
                onClick={finishSubZone}
                disabled={!closeProjectPolygon(vertices)}
              >
                Save sub-zone
              </button>
              <button
                type="button"
                className="rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50"
                onClick={cancelDrawing}
              >
                Cancel
              </button>
            </>
          )}
          {drawingTarget ? (
            <>
              <button
                type="button"
                className="rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50"
                onClick={() => updateVertices(verticesRef.current.slice(0, -1))}
                disabled={vertices.length === 0}
              >
                Undo point
              </button>
              <button
                type="button"
                className="rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50"
                onClick={() => updateVertices([])}
                disabled={vertices.length === 0}
              >
                Clear draft
              </button>
            </>
          ) : null}
        </div>
      </div>
      {drawingTarget?.kind === "subZone" ? (
        <label className="block max-w-md space-y-1.5 text-sm font-medium">
          Sub-zone name
          <input
            value={subZoneName}
            onChange={(event) => updateSubZoneName(event.target.value)}
            maxLength={120}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      ) : drawingTarget === null ? (
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-60 flex-1 space-y-1.5 text-sm font-medium">
            New sub-zone name
            <input
              value={subZoneName}
              onChange={(event) => updateSubZoneName(event.target.value)}
              maxLength={120}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
          <button
            type="button"
            className="inline-flex min-h-10 items-center rounded-md border border-border px-3 text-xs font-semibold hover:bg-muted"
            onClick={startNewSubZone}
          >
            Draw sub-zone
          </button>
        </div>
      ) : null}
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
      {subZones.length > 0 ? (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold">Saved sub-zones</h4>
          <ul className="space-y-2">
            {subZones.map((subZone) => (
              <li
                key={subZone.zoneId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border px-3 py-2"
              >
                <span className="text-sm">{subZone.name}</span>
                <button
                  type="button"
                  className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
                  onClick={() => startSubZoneEditing(subZone)}
                  disabled={drawingTarget !== null}
                >
                  Edit sub-zone
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {editorError ? (
        <p role="alert" className="text-sm text-destructive">
          {editorError}
        </p>
      ) : null}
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
        {drawingTarget
          ? `${vertices.length} ${
              drawingTarget.kind === "perimeter" ? "boundary" : "sub-zone"
            } point${vertices.length === 1 ? "" : "s"} · ${
              closeProjectPolygon(vertices)
                ? "ready to finish"
                : "add at least three distinct points"
            }`
          : `${getVertices(polygon).length} boundary points · saved geometry`}
      </p>
    </section>
  );
}
