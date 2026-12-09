"use client";

import { useEffect, useRef, useState } from "react";
import {
  Map as MaplibreglMap,
  type Map as MaplibreglMapType,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { syntheticDemo } from "../lib/synthetic-demo";

const MAP_STYLE =
  "https://demotiles.maplibre.org/style.json";

export interface MapDemoProps {
  className?: string;
}

/**
 * Renders an interactive MapLibre map showing the synthetic demo site
 * perimeter and work-package zones. Purely presentational: no geofencing
 * enforcement, no live GPS, no server calls. Safe to run in local dev and
 * on Vercel without code changes.
 */
export function MapDemo({ className }: MapDemoProps) {
  const mapRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<MaplibreglMapType | null>(null);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return;

    const map = new MaplibreglMap({
      container: mapRef.current as HTMLElement,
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
          "fill-color": "#f59e0b",
          "fill-opacity": 0.15,
        },
      });
      map.addLayer({
        id: "site-perimeter-line",
        type: "line",
        source: "site-perimeter",
        paint: {
          "line-color": "#f59e0b",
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
            "fill-color": "#3b82f6",
            "fill-opacity": 0.1,
          },
        });
        map.addLayer({
          id: `zone-${feature.properties.id}-line`,
          type: "line",
          source: `zone-${feature.properties.id}`,
          paint: {
            "line-color": "#3b82f6",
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
    <div className={`relative w-full h-96 rounded-lg border border-stone-300 ${className ?? ""}`}>
      <div ref={mapRef} className="absolute inset-0" />
      {!isReady && (
        <div className="absolute inset-0 flex items-center justify-center bg-stone-50/50">
          <span className="text-sm text-stone-500">Loading map…</span>
        </div>
      )}
    </div>
  );
}
