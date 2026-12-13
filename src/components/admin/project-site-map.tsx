"use client";

import { useEffect, useRef, useState } from "react";
import {
  Map as MapLibreMap,
  type GeoJSONSource,
  type Map as MapLibreMapType,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { ProjectPolygon } from "@/lib/models/project";

const MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";
const DEFAULT_CENTER: [number, number] = [-98.5795, 39.8283];

export interface ProjectSitePin {
  id: string;
  longitude: number;
  latitude: number;
  status: "clear" | "review" | "alert";
}

interface SiteMapFeatureCollection {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    geometry:
      | ProjectPolygon
      | { type: "Point"; coordinates: [number, number] };
    properties: Record<string, string>;
  }>;
}

function createBoundaryData(geofence: ProjectPolygon): SiteMapFeatureCollection {
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: geofence,
        properties: { kind: "perimeter" },
      },
    ],
  };
}

function createPinData(pins: readonly ProjectSitePin[]): SiteMapFeatureCollection {
  return {
    type: "FeatureCollection",
    features: pins.map((pin) => ({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [pin.longitude, pin.latitude],
      },
      properties: { status: pin.status },
    })),
  };
}

export function ProjectSiteMap({
  geofence,
  pins,
}: {
  geofence: ProjectPolygon;
  pins: ProjectSitePin[];
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMapType | null>(null);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const styles = getComputedStyle(container);
    const perimeterColor = styles.getPropertyValue("--chart-actual").trim();
    if (!perimeterColor) {
      throw new Error("Map color tokens are not configured.");
    }

    const firstCoordinate = geofence.coordinates[0]?.[0];
    const center: [number, number] = firstCoordinate
      ? [firstCoordinate[0], firstCoordinate[1]]
      : DEFAULT_CENTER;
    const map = new MapLibreMap({
      container,
      style: MAP_STYLE,
      center,
      zoom: geofence.coordinates.length > 0 ? 16 : 3.3,
    });
    map.on("load", () => {
      map.addSource("project-site-boundary", {
        type: "geojson",
        data: createBoundaryData(geofence),
      });
      map.addLayer({
        id: "project-site-boundary-fill",
        type: "fill",
        source: "project-site-boundary",
        paint: {
          "fill-color": perimeterColor,
          "fill-opacity": 0.13,
        },
      });
      map.addLayer({
        id: "project-site-boundary-line",
        type: "line",
        source: "project-site-boundary",
        paint: {
          "line-color": perimeterColor,
          "line-width": 3,
        },
      });
      map.addSource("project-site-gps", {
        type: "geojson",
        data: createPinData(pins),
      });
      map.addLayer({
        id: "project-site-gps-pins",
        type: "circle",
        source: "project-site-gps",
        paint: {
          "circle-color": [
            "match",
            ["get", "status"],
            "alert",
            "#dc2626",
            "review",
            "#d97706",
            "#059669",
          ],
          "circle-radius": 7,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });
      setMapReady(true);
    });
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, [geofence, pins]);

  useEffect(() => {
    const source = mapRef.current?.getSource("project-site-gps");
    if (source?.type === "geojson") {
      (source as GeoJSONSource).setData(createPinData(pins));
    }
  }, [pins]);

  return (
    <div className="mapcn-map relative h-[22rem] overflow-hidden rounded-lg border border-border bg-muted">
      <div
        ref={containerRef}
        className="absolute inset-0"
        role="region"
        aria-label="Project site map"
      />
      {!mapReady ? (
        <div
          className="pointer-events-none absolute inset-0 grid place-items-center bg-muted/50"
          role="status"
          aria-live="polite"
        >
          <span className="rounded-md bg-card px-3 py-2 text-xs text-muted-foreground">
            Loading site map…
          </span>
        </div>
      ) : null}
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-md border border-border bg-card/95 px-3 py-2 text-xs text-muted-foreground shadow-sm">
        {pins.length} stored GPS point{pins.length === 1 ? "" : "s"} · on-demand
        submissions only
      </div>
    </div>
  );
}
