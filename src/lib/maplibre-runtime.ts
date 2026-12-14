import type {
  Map as MapLibreMap,
  MissingStyleImageResolver,
  StyleImageSource,
} from "maplibre-gl";

type ResizableMap = Pick<MapLibreMap, "resize">;
type StyleImageMap = {
  addImage(id: string, image: StyleImageSource): unknown;
  setMissingStyleImageResolver(resolver: MissingStyleImageResolver): unknown;
};

const OFFICE_ICON_SIZE = 20;
const OFFICE_BLUE = [37, 99, 235, 255] as const;
const OFFICE_WHITE = [255, 255, 255, 255] as const;

export function observeMapResize(
  map: ResizableMap,
  container: Element,
): () => void {
  const observer = new ResizeObserver(() => map.resize());
  observer.observe(container);
  return () => observer.disconnect();
}

function createOfficeIcon(): StyleImageSource {
  const data = new Uint8Array(OFFICE_ICON_SIZE * OFFICE_ICON_SIZE * 4);

  for (let y = 2; y <= 18; y += 1) {
    for (let x = 4; x <= 15; x += 1) {
      const isRoof = y <= 4 && x >= 6 && x <= 13;
      const isBuilding = y >= 4;
      if (!isRoof && !isBuilding) continue;

      const isWindow =
        ((x === 6 || x === 7 || x === 12 || x === 13) &&
          (y === 7 || y === 8 || y === 11 || y === 12)) ||
        (x >= 9 && x <= 10 && y >= 14);
      data.set(
        isWindow ? OFFICE_WHITE : OFFICE_BLUE,
        (y * OFFICE_ICON_SIZE + x) * 4,
      );
    }
  }

  return {
    width: OFFICE_ICON_SIZE,
    height: OFFICE_ICON_SIZE,
    data,
  };
}

export function installOpenFreeMapOfficeIconFallback(
  map: StyleImageMap,
): void {
  map.setMissingStyleImageResolver((id) => {
    if (id === "office") {
      map.addImage(id, createOfficeIcon());
    }
  });
}

export function getMapErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "The map could not be initialized. Check WebGL2 support and map connectivity.";
}
