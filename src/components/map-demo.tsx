"use client";

import { useEffect, useRef, useState } from "react";
import {
  Map as MaplibreglMap,
  type Map as MaplibreglMapType,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { syntheticDemo } from "../lib/synthetic-demo";

const MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";

export interface MapDemoProps {
  className?: string;
}

/**
 * Renders an interactive MapLibre map showing the synthetic demo site
 * perimeter and work-package zones. Purely presentational: no geofencing
 * enforcement, no live GPS, no server calls. It has no hosting-specific
 * behavior.
 */
export function MapDemo({ className }: MapDemoProps) {
  const mapRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<MaplibreglMapType | null>(null);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    const container = mapRef.current;
    if (!container || mapInstanceRef.current) return;

    const designTokens = getComputedStyle(container);
    const perimeterColor = designTokens
      .getPropertyValue("--chart-actual")
      .trim();
    const zoneColor = designTokens.getPropertyValue("--chart-planned").trim();
    if (!perimeterColor || !zoneColor) {
      throw new Error("Map color tokens are not configured");
    }

    const map = new MaplibreglMap({
      container,
      style: MAP_STYLE,
      center: syntheticDemo.referencePoint,
      zoom: 17,
    });

    map.on("load", () => {
      const perimeter = syntheticDemo.map.features.find(
        (f) => f.properties.id === "site-perimeter",
      );
      if (!perimeter) throw new Error("Site perimeter feature is missing");

      // Add the site perimeter as a filled polygon
      map.addSource("site-perimeter", {
        type: "geojson",
        data: perimeter,
      });
      map.addLayer({
        id: "site-perimeter-fill",
        type: "fill",
        source: "site-perimeter",
        paint: {
          "fill-color": perimeterColor,
          "fill-opacity": 0.15,
        },
      });
      map.addLayer({
        id: "site-perimeter-line",
        type: "line",
        source: "site-perimeter",
        paint: {
          "line-color": perimeterColor,
          "line-width": 3,
        },
      });

      // Add work-package zones
      for (const feature of syntheticDemo.map.features) {
        if (feature.properties.id === "site-perimeter") continue;
        map.addSource(`zone-${feature.properties.id}`, {
          type: "geojson",
          data: feature,
        });
        map.addLayer({
          id: `zone-${feature.properties.id}-fill`,
          type: "fill",
          source: `zone-${feature.properties.id}`,
          paint: {
            "fill-color": zoneColor,
            "fill-opacity": 0.1,
          },
        });
        map.addLayer({
          id: `zone-${feature.properties.id}-line`,
          type: "line",
          source: `zone-${feature.properties.id}`,
          paint: {
            "line-color": zoneColor,
            "line-width": 2,
          },
        });
      }

      mapInstanceRef.current = map;
      setIsReady(true);
    });

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      setIsReady(false);
    };
  }, []);

  return (
    <div
      className={`mapcn-map relative h-96 w-full overflow-hidden rounded-lg border border-border bg-card ${className ?? ""}`}
    >
      <div
        ref={mapRef}
        className="absolute inset-0"
        role="region"
        aria-label="Interactive construction site map"
      />
      {!isReady && (
        <div
          className="absolute inset-0 flex items-center justify-center bg-muted/50"
          role="status"
          aria-live="polite"
        >
          <span className="text-sm text-muted-foreground">Loading map…</span>
        </div>
      )}
    </div>
  );
}
