export const WORKER_TYPES = [
  "general_laborer",
  "heavy_equipment_operator",
  "concrete_finisher",
  "ironworker_steel_erector",
  "roofer",
  "exterior_panel_installer",
  "fire_sprinkler_fitter",
  "loading_dock_installer",
  "electrical_lighting_installer",
] as const;

export type WorkerType = (typeof WORKER_TYPES)[number];
