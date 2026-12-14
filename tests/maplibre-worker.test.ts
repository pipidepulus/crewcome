import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("maplibre-gl", () => ({
  setWorkerUrl: vi.fn(),
}));

import { setWorkerUrl } from "maplibre-gl";

const mapComponents = [
  "src/components/map-demo.tsx",
  "src/components/admin/project-geofence-editor.tsx",
  "src/components/admin/project-site-map.tsx",
] as const;

describe("MapLibre worker setup", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("sets the static worker URL once in the browser", async () => {
    vi.stubGlobal("window", {
      location: { origin: "http://localhost:3000" },
    });
    vi.resetModules();

    const { ensureMapLibreWorker } =
      await import("../src/lib/maplibre-worker");

    ensureMapLibreWorker(setWorkerUrl);
    ensureMapLibreWorker(setWorkerUrl);

    expect(setWorkerUrl).toHaveBeenCalledOnce();
    expect(setWorkerUrl).toHaveBeenCalledWith(
      "http://localhost:3000/maplibre/maplibre-gl-worker.mjs",
    );
  });

  it("does not configure the worker during server rendering", async () => {
    vi.stubGlobal("window", undefined);
    vi.resetModules();

    const { ensureMapLibreWorker } =
      await import("../src/lib/maplibre-worker");

    expect(() => ensureMapLibreWorker(setWorkerUrl)).not.toThrow();
    expect(setWorkerUrl).not.toHaveBeenCalled();
  });

  it.each(mapComponents)(
    "configures the worker before creating a map in %s",
    async (componentPath) => {
      const source = await readFile(
        new URL(`../${componentPath}`, import.meta.url),
        "utf8",
      );
      const mapLibreImport = source.match(
        /import\s*\{([\s\S]*?)\}\s*from "maplibre-gl";/,
      );
      const helperCallIndex = source.indexOf(
        "ensureMapLibreWorker(setWorkerUrl);",
      );
      const mapConstructorIndex = source.search(
        /new\s+(?:MapLibreMap|MaplibreglMap)\s*\(/,
      );

      expect(mapLibreImport?.[1]).toContain("setWorkerUrl");
      expect(source).toContain(
        'import { ensureMapLibreWorker } from "@/lib/maplibre-worker";',
      );
      expect(helperCallIndex).toBeGreaterThanOrEqual(0);
      expect(mapConstructorIndex).toBeGreaterThan(helperCallIndex);
    },
  );
});
