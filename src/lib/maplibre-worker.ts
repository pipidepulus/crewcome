let workerUrlConfigured = false;

export function ensureMapLibreWorker(setWorkerUrl: (url: string) => void): void {
  if (typeof window === "undefined" || workerUrlConfigured) return;

  setWorkerUrl(
    new URL(
      "/maplibre/maplibre-gl-worker.mjs",
      window.location.origin,
    ).href,
  );
  workerUrlConfigured = true;
}
