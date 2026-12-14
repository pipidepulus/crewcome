import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  Map as MapLibreMap,
  MissingStyleImageResolver,
  StyleImageSource,
} from "maplibre-gl";
import { MapStatusOverlay } from "@/components/map-status-overlay";
import {
  getMapErrorMessage,
  installOpenFreeMapOfficeIconFallback,
  observeMapResize,
} from "@/lib/maplibre-runtime";

class TestResizeObserver implements ResizeObserver {
  static latest: TestResizeObserver | undefined;
  readonly observedElements: Element[] = [];
  disconnected = false;

  constructor(private readonly callback: ResizeObserverCallback) {
    TestResizeObserver.latest = this;
  }

  observe(target: Element): void {
    this.observedElements.push(target);
  }

  unobserve(): void {}

  disconnect(): void {
    this.disconnected = true;
  }

  notify(): void {
    this.callback([], this);
  }
}

function getLatestResizeObserver(): TestResizeObserver | undefined {
  return TestResizeObserver.latest;
}

class TestStyleMap {
  readonly images = new Map<string, StyleImageSource>();
  resolver: MissingStyleImageResolver | null = null;

  addImage(id: string, image: StyleImageSource): this {
    this.images.set(id, image);
    return this;
  }

  setMissingStyleImageResolver(
    resolver: MissingStyleImageResolver | null,
  ): this {
    this.resolver = resolver;
    return this;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("MapLibre runtime helpers", () => {
  it("resizes on container changes and disconnects its observer", () => {
    TestResizeObserver.latest = undefined;
    vi.stubGlobal("ResizeObserver", TestResizeObserver);

    const container = {} as Element;
    const map: Pick<MapLibreMap, "resize"> = { resize: vi.fn() };
    const stopObserving = observeMapResize(map, container);
    const observer = getLatestResizeObserver();

    expect(observer?.observedElements).toEqual([container]);
    observer?.notify();
    expect(map.resize).toHaveBeenCalledOnce();

    stopObserving();
    expect(observer?.disconnected).toBe(true);
  });

  it("provides an office icon only when the OpenFreeMap style requests it", () => {
    const map = new TestStyleMap();
    installOpenFreeMapOfficeIconFallback(map);

    expect(map.resolver).not.toBeNull();
    map.resolver?.("unrelated-icon");
    expect(map.images.size).toBe(0);

    map.resolver?.("office");
    const image = map.images.get("office");
    expect(image).toMatchObject({ width: 20, height: 20 });
    if (!image || !("data" in image) || !(image.data instanceof Uint8Array)) {
      throw new Error("Office icon was not added.");
    }
    expect(
      Array.from(image.data).some(
        (value, index) => index % 4 === 3 && value === 255,
      ),
    ).toBe(true);
  });

  it("renders loading and runtime errors visibly", () => {
    const errorMarkup = renderToStaticMarkup(
      createElement(MapStatusOverlay, {
        isReady: false,
        error: "WebGL2 is required",
        loadingMessage: "Loading map…",
      }),
    );
    expect(errorMarkup).toContain('role="alert"');
    expect(errorMarkup).toContain("WebGL2 is required");

    const loadingMarkup = renderToStaticMarkup(
      createElement(MapStatusOverlay, {
        isReady: false,
        error: null,
        loadingMessage: "Loading map…",
      }),
    );
    expect(loadingMarkup).toContain('role="status"');
    expect(loadingMarkup).toContain("Loading map…");
  });

  it("preserves useful errors and explains unknown failures", () => {
    expect(getMapErrorMessage(new Error("Style request failed"))).toBe(
      "Style request failed",
    );
    expect(getMapErrorMessage({})).toContain("WebGL2 support");
  });
});
