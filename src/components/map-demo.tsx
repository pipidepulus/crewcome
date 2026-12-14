"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import {
  Map as MaplibreglMap,
  NavigationControl,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type GeoJSONSource,
  type MapGeoJSONFeature,
  type Map as MaplibreglMapType,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { ensureMapLibreWorker } from "@/lib/maplibre-worker";
import {
  getMapErrorMessage,
  installOpenFreeMapOfficeIconFallback,
  observeMapResize,
} from "@/lib/maplibre-runtime";
import { MAP_STYLES, type MapStyleMode } from "@/lib/map-styles";
import { syntheticDemo } from "../lib/synthetic-demo";
import {
  createDemoWorkPackageFeatureCollection,
  DEMO_WORK_PACKAGE_VISUALS,
  getDemoPinPopupText,
} from "../lib/synthetic-demo-map";
import { MapStatusOverlay } from "./map-status-overlay";
import { MapStyleControl } from "./map-style-control";

export interface MapDemoProps {
  className?: string;
}

function getSyntheticDemoBounds(): [[number, number], [number, number]] {
  const perimeter = syntheticDemo.map.features.find(
    (feature) => feature.properties.id === "site-perimeter",
  );
  const outsideSample = syntheticDemo.gpsExamples.find(
    (example) => example.status === "OUTSIDE_PERIMETER",
  );
  if (!perimeter) throw new Error("Site perimeter feature is missing");
  if (!outsideSample) {
    throw new Error("Outside-perimeter GPS example is missing");
  }

  const positions = perimeter.geometry.coordinates.flat();
  const longitudes = positions.map(([longitude]) => longitude);
  const latitudes = positions.map(([, latitude]) => latitude);
  return [
    [
      Math.min(...longitudes, outsideSample.lng),
      Math.min(...latitudes, outsideSample.lat),
    ],
    [
      Math.max(...longitudes, outsideSample.lng),
      Math.max(...latitudes, outsideSample.lat),
    ],
  ];
}

function getStringProperty(
  feature: MapGeoJSONFeature,
  property: string,
): string | null {
  const value = feature.properties?.[property];
  return typeof value === "string" ? value : null;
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
  const mapStyleRef = useRef<MapStyleMode>("map");
  const [mapStyle, setMapStyle] = useState<MapStyleMode>("map");
  const [isReady, setIsReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [hoveredWorkPackageId, setHoveredWorkPackageId] = useState<
    string | null
  >(null);
  const [selectedWorkPackageId, setSelectedWorkPackageId] = useState<
    string | null
  >(null);
  const activeWorkPackageId =
    hoveredWorkPackageId ?? selectedWorkPackageId;
  const activeWorkPackageIdRef = useRef<string | null>(null);

  const changeMapStyle = (nextStyle: MapStyleMode) => {
    if (mapStyleRef.current === nextStyle) return;
    mapStyleRef.current = nextStyle;
    setMapStyle(nextStyle);
    mapInstanceRef.current?.setStyle(MAP_STYLES[nextStyle], { diff: false });
  };

  useEffect(() => {
    activeWorkPackageIdRef.current = activeWorkPackageId;
    const map = mapInstanceRef.current;
    if (!map?.isStyleLoaded()) return;
    const source = map.getSource("demo-zones") as GeoJSONSource | undefined;
    source?.setData(
      createDemoWorkPackageFeatureCollection(activeWorkPackageId),
    );
  }, [activeWorkPackageId]);

  useEffect(() => {
    const container = mapRef.current;
    if (!container || mapInstanceRef.current) return;
    setIsReady(false);
    setMapError(null);

    const designTokens = getComputedStyle(container);
    const perimeterColor = designTokens
      .getPropertyValue("--chart-actual")
      .trim();
    if (!perimeterColor) {
      startTransition(() => setMapError("Map color tokens are not configured."));
      return;
    }

    ensureMapLibreWorker(setWorkerUrl);
    let map: MaplibreglMapType;
    try {
      map = new MaplibreglMap({
        container,
        style: MAP_STYLES[mapStyleRef.current],
        center: syntheticDemo.referencePoint,
        trackResize: false,
      });
    } catch (error) {
      const message = getMapErrorMessage(error);
      startTransition(() => setMapError(message));
      return;
    }

    mapInstanceRef.current = map;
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
    const layerId = "demo-zones-hit";
    const pinLayerId = "demo-pin-circles";
    let popup: Popup | null = null;
    let pinnedFeatureKey: string | null = null;
    let interactionsInstalled = false;

    const getFeaturePopupDetails = (feature: MapGeoJSONFeature) => {
      const workPackageId = getStringProperty(feature, "workPackageId");
      if (workPackageId) {
        const workPackage = syntheticDemo.workPackages.find(
          (item) => item.id === workPackageId,
        );
        const visual = DEMO_WORK_PACKAGE_VISUALS[workPackageId];
        if (!workPackage || !visual) return null;
        return {
          key: `zone:${workPackageId}`,
          workPackageId,
          text: `${workPackage.name} · ${visual.description}`,
        };
      }

      const kind = getStringProperty(feature, "kind");
      if (kind === "supervisor" || kind === "outside") {
        return {
          key: `pin:${kind}`,
          workPackageId: null,
          text: getDemoPinPopupText(kind),
        };
      }
      return null;
    };

    const showPopup = (
      event: { lngLat: { lng: number; lat: number } },
      text: string,
    ) => {
      if (!popup) return;
      const content = document.createElement("div");
      content.className = "text-sm";
      content.textContent = text;
      popup.setLngLat(event.lngLat).setDOMContent(content).addTo(map);
    };

    const installMapInteractions = () => {
      if (interactionsInstalled) return;
      interactionsInstalled = true;
      popup = new Popup({ closeButton: true, closeOnClick: false });
      popup.on("close", () => {
        pinnedFeatureKey = null;
      });

      const setPointerCursor = () => {
        map.getCanvas().style.cursor = "pointer";
      };
      const clearLayerHover = () => {
        map.getCanvas().style.cursor = "";
        setHoveredWorkPackageId(null);
        if (pinnedFeatureKey === null) popup?.remove();
      };
      map.on("mouseenter", layerId, setPointerCursor);
      map.on("mouseleave", layerId, clearLayerHover);
      map.on("mouseenter", pinLayerId, setPointerCursor);
      map.on("mouseleave", pinLayerId, clearLayerHover);

      map.on("mousemove", (event) => {
        const features = map.queryRenderedFeatures(event.point, {
          layers: [pinLayerId, layerId],
        });
        const feature =
          features.find((item) => item.layer.id === pinLayerId) ??
          features.find((item) => item.layer.id === layerId);
        if (!feature) {
          map.getCanvas().style.cursor = "";
          setHoveredWorkPackageId(null);
          if (pinnedFeatureKey === null) popup?.remove();
          return;
        }

        map.getCanvas().style.cursor = "pointer";
        const details = getFeaturePopupDetails(feature);
        if (!details) return;
        setHoveredWorkPackageId(details.workPackageId);
        if (pinnedFeatureKey !== details.key) pinnedFeatureKey = null;
        if (pinnedFeatureKey === null) showPopup(event, details.text);
      });

      map.on("click", (event) => {
        const features = map.queryRenderedFeatures(event.point, {
          layers: [pinLayerId, layerId],
        });
        const feature =
          features.find((item) => item.layer.id === pinLayerId) ??
          features.find((item) => item.layer.id === layerId);
        if (!feature) {
          pinnedFeatureKey = null;
          popup?.remove();
          setHoveredWorkPackageId(null);
          setSelectedWorkPackageId(null);
          return;
        }

        const details = getFeaturePopupDetails(feature);
        if (!details) return;
        if (details.workPackageId) {
          const workPackageId = details.workPackageId;
          setHoveredWorkPackageId(workPackageId);
          setSelectedWorkPackageId((selectedId) =>
            selectedId === workPackageId ? null : workPackageId,
          );
        } else {
          setHoveredWorkPackageId(null);
        }
        pinnedFeatureKey = details.key;
        showPopup(event, details.text);
      });
    };

    const addMapLayers = () => {
      if (disposed) return;
      const perimeter = syntheticDemo.map.features.find(
        (f) => f.properties.id === "site-perimeter",
      );
      if (!perimeter) throw new Error("Site perimeter feature is missing");

      if (!map.getSource("site-perimeter")) {
        map.addSource("site-perimeter", {
          type: "geojson",
          data: perimeter,
        });
      }
      if (!map.getLayer("site-perimeter-fill")) {
        map.addLayer({
          id: "site-perimeter-fill",
          type: "fill",
          source: "site-perimeter",
          paint: {
            "fill-color": perimeterColor,
            "fill-opacity": 0.15,
          },
        });
      }
      if (!map.getLayer("site-perimeter-line")) {
        map.addLayer({
          id: "site-perimeter-line",
          type: "line",
          source: "site-perimeter",
          paint: {
            "line-color": perimeterColor,
            "line-width": 3,
          },
        });
      }

      if (!map.getSource("demo-zones")) {
        map.addSource("demo-zones", {
          type: "geojson",
          data: createDemoWorkPackageFeatureCollection(
            activeWorkPackageIdRef.current,
          ),
        });
      }
      if (!map.getLayer("demo-zones-fill")) {
        map.addLayer({
          id: "demo-zones-fill",
          type: "fill",
          source: "demo-zones",
          filter: ["==", ["get", "active"], false],
          paint: {
            "fill-color": ["get", "color"],
            "fill-opacity": ["case", ["get", "dimmed"], 0.05, 0.2],
          },
        });
      }
      if (!map.getLayer(layerId)) {
        map.addLayer({
          id: "demo-zones-hit",
          type: "fill",
          source: "demo-zones",
          paint: {
            "fill-color": "#000000",
            "fill-opacity": 0.001,
          },
        });
      }
      if (!map.getLayer("demo-zones-line")) {
        map.addLayer({
          id: "demo-zones-line",
          type: "line",
          source: "demo-zones",
          filter: ["==", ["get", "active"], false],
          paint: {
            "line-color": ["get", "color"],
            "line-opacity": ["case", ["get", "dimmed"], 0.55, 1],
            "line-width": 2.5,
          },
        });
      }
      if (!map.getLayer("demo-zones-active-fill")) {
        map.addLayer({
          id: "demo-zones-active-fill",
          type: "fill",
          source: "demo-zones",
          filter: ["==", ["get", "active"], true],
          paint: {
            "fill-color": ["get", "color"],
            "fill-opacity": 0.42,
          },
        });
      }
      if (!map.getLayer("demo-zones-active-line")) {
        map.addLayer({
          id: "demo-zones-active-line",
          type: "line",
          source: "demo-zones",
          filter: ["==", ["get", "active"], true],
          paint: {
            "line-color": ["get", "color"],
            "line-width": 4,
          },
        });
      }

      const outsideSample = syntheticDemo.gpsExamples.find(
        (example) => example.status === "OUTSIDE_PERIMETER",
      );
      if (!outsideSample) {
        throw new Error("Outside-perimeter GPS example is missing");
      }
      const outsideSampleCoordinates: [number, number] = [
        outsideSample.lng,
        outsideSample.lat,
      ];
      if (!map.getSource("demo-pins")) {
        map.addSource("demo-pins", {
          type: "geojson",
          data: {
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: {
                  label: syntheticDemo.supervisorId,
                  kind: "supervisor",
                },
                geometry: {
                  type: "Point",
                  coordinates: syntheticDemo.referencePoint,
                },
              },
              {
                type: "Feature",
                properties: { label: "Outside sample", kind: "outside" },
                geometry: {
                  type: "Point",
                  coordinates: outsideSampleCoordinates,
                },
              },
            ],
          },
        });
      }
      if (!map.getLayer(pinLayerId)) {
        map.addLayer({
          id: pinLayerId,
          type: "circle",
          source: "demo-pins",
          paint: {
            "circle-radius": 6,
            "circle-color": [
              "match",
              ["get", "kind"],
              "outside",
              "#dc2626",
              "#2563eb",
            ],
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 2,
          },
        });
      }
      if (!map.getLayer("demo-pin-labels")) {
        map.addLayer({
          id: "demo-pin-labels",
          type: "symbol",
          source: "demo-pins",
          layout: {
            "text-field": ["get", "label"],
            "text-size": 12,
            "text-anchor": "left",
            "text-offset": [0.8, 0],
            "text-allow-overlap": true,
          },
          paint: {
            "text-color": "#111827",
            "text-halo-color": "#ffffff",
            "text-halo-width": 1.5,
          },
        });
      }
      installMapInteractions();
    };

    map.on("style.load", addMapLayers);
    map.on("load", () => {
      if (disposed) return;
      map.fitBounds(getSyntheticDemoBounds(), {
        padding: 72,
        maxZoom: 17.2,
      });
      setIsReady(true);
    });

    return () => {
      disposed = true;
      stopObservingResize();
      popup?.remove();
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  return (
    <div className="w-full space-y-3">
      <div
        className={`mapcn-map relative h-96 w-full overflow-hidden rounded-lg border border-border bg-card ${className ?? ""}`}
      >
        <div className="absolute inset-0">
          <div
            ref={mapRef}
            style={{ width: "100%", height: "100%" }}
            role="region"
            aria-label="Interactive construction site map"
          />
        </div>
        <MapStatusOverlay
          isReady={isReady}
          error={mapError}
          loadingMessage="Loading map…"
        />
        <MapStyleControl value={mapStyle} onChange={changeMapStyle} />
      </div>
      <section
        aria-label="Illustrative map legend"
        className="space-y-3 rounded-lg border border-border bg-card p-3 text-xs"
      >
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <span className="inline-flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-blue-600" aria-hidden="true" />
            {syntheticDemo.supervisorId} reference
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-red-600" aria-hidden="true" />
            Outside-perimeter sample
          </span>
          <span className="inline-flex items-center gap-2">
            <span
              className="h-0.5 w-4"
              style={{ backgroundColor: "var(--chart-actual)" }}
              aria-hidden="true"
            />
            Site perimeter
          </span>
          <span className="inline-flex items-center gap-2">
            <span
              className="h-0.5 w-4"
              style={{ backgroundColor: "var(--chart-planned)" }}
              aria-hidden="true"
            />
            Work-package sub-zones
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {syntheticDemo.workPackages.map((workPackage) => (
            <button
              type="button"
              key={workPackage.id}
              aria-label={`${workPackage.name}: ${DEMO_WORK_PACKAGE_VISUALS[workPackage.id].description}`}
              aria-pressed={selectedWorkPackageId === workPackage.id}
              className={`inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-1 transition-shadow ${
                activeWorkPackageId === workPackage.id
                  ? "ring-2 ring-primary ring-offset-1"
                  : "hover:bg-muted/70"
              }`}
              onMouseEnter={() =>
                setHoveredWorkPackageId(workPackage.id)
              }
              onMouseLeave={(event) => {
                if (document.activeElement !== event.currentTarget) {
                  setHoveredWorkPackageId(null);
                }
              }}
              onFocus={() => setHoveredWorkPackageId(workPackage.id)}
              onBlur={(event) => {
                if (!event.currentTarget.matches(":hover")) {
                  setHoveredWorkPackageId(null);
                }
              }}
              onClick={() => {
                setSelectedWorkPackageId((selectedId) =>
                  selectedId === workPackage.id ? null : workPackage.id,
                );
                setHoveredWorkPackageId(workPackage.id);
              }}
            >
              <span
                className="text-sm leading-none"
                style={{
                  color: DEMO_WORK_PACKAGE_VISUALS[workPackage.id].color,
                }}
                aria-hidden="true"
              >
                ●
              </span>
              {workPackage.name}
            </button>
          ))}
        </div>
        <p className="text-muted-foreground">
          Synthetic illustration only; pins are not live GPS and boundaries are
          not surveyed.
        </p>
      </section>
    </div>
  );
}
