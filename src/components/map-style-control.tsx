"use client";

import type { MapStyleMode } from "@/lib/map-styles";

export function MapStyleControl({
  value,
  onChange,
}: {
  value: MapStyleMode;
  onChange: (style: MapStyleMode) => void;
}) {
  const buttonClass =
    "rounded px-2.5 py-1 text-xs font-medium transition-colors";

  return (
    <div
      role="group"
      aria-label="Map style"
      className="absolute left-3 top-3 z-20 inline-flex items-center gap-1 rounded-md border border-border bg-card/95 p-1 shadow-sm"
    >
      <button
        type="button"
        aria-pressed={value === "map"}
        className={`${buttonClass} ${
          value === "map"
            ? "bg-primary text-primary-foreground"
            : "text-foreground hover:bg-muted"
        }`}
        onClick={() => onChange("map")}
      >
        Map
      </button>
      <button
        type="button"
        aria-pressed={value === "satellite"}
        className={`${buttonClass} ${
          value === "satellite"
            ? "bg-primary text-primary-foreground"
            : "text-foreground hover:bg-muted"
        }`}
        onClick={() => onChange("satellite")}
      >
        Satellite
      </button>
    </div>
  );
}
