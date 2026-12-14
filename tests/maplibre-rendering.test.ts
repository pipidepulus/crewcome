import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const mapComponents = [
  "src/components/map-demo.tsx",
  "src/components/admin/project-geofence-editor.tsx",
  "src/components/admin/project-site-map.tsx",
] as const;

describe("MapLibre rendering resilience", () => {
  it.each(mapComponents)(
    "handles resize, provider icons, errors, and cleanup in %s",
    async (componentPath) => {
      const source = await readFile(
        new URL(`../${componentPath}`, import.meta.url),
        "utf8",
      );

      expect(source).toContain("trackResize: false");
      expect(source).toContain("observeMapResize(map, container)");
      expect(source).toContain("installOpenFreeMapOfficeIconFallback(map)");
      expect(source).toContain('<div className="absolute inset-0">');
      expect(source).toContain('style={{ width: "100%", height: "100%" }}');
      expect(source).toMatch(/map\.addControl\(\s*new NavigationControl/);
      expect(source).toContain("map.addControl(new ScaleControl");
      expect(source).toContain('map.on("style.load", addMapLayers)');
      expect(source).toContain("<MapStyleControl");
      expect(source).toContain(".setStyle(MAP_STYLES[nextStyle], { diff: false })");
      expect(source).toContain('map.on("error"');
      expect(source).toContain("<MapStatusOverlay");
      expect(source).toContain("map.remove()");
      expect(source).toMatch(/(?:mapRef|mapInstanceRef)\.current = null/);
    },
  );

  it("shows a navigable, labeled, illustrative demo map", async () => {
    const source = await readFile(
      new URL("../src/components/map-demo.tsx", import.meta.url),
      "utf8",
    );

    expect(source).toContain("map.fitBounds(getSyntheticDemoBounds(), {");
    expect(source).toContain("padding: 72");
    expect(source).toContain("maxZoom: 17.2");
    expect(source).toContain("syntheticDemo.supervisorId");
    expect(source).toContain("syntheticDemo.gpsExamples");
    expect(source).toContain('aria-label="Illustrative map legend"');
    expect(source).toContain("OUTSIDE_PERIMETER");
  });

  it("supports interactive demo zones, pins, and safe popups", async () => {
    const source = await readFile(
      new URL("../src/components/map-demo.tsx", import.meta.url),
      "utf8",
    );

    expect(source).toContain("DEMO_WORK_PACKAGE_VISUALS");
    expect(source).toContain("createDemoWorkPackageFeatureCollection");
    expect(source).toContain('id: "demo-zones-hit"');
    expect(source).toContain('map.on("mouseenter", layerId');
    expect(source).toContain('map.on("mouseleave", layerId');
    expect(source).toContain('map.on("mousemove"');
    expect(source).toContain('map.on("click"');
    expect(source).toContain("queryRenderedFeatures");
    expect(source).toContain("setDOMContent");
    expect(source).not.toContain("setHTML");
  });

  it("uses English labels in the shared map style control", async () => {
    const source = await readFile(
      new URL("../src/components/map-style-control.tsx", import.meta.url),
      "utf8",
    );

    expect(source).toMatch(/>\s*Map\s*</);
    expect(source).toMatch(/>\s*Satellite\s*</);
    expect(source).not.toContain("Mapa");
    expect(source).not.toContain("Satélite");
  });
});
