import { syntheticDemo } from "./synthetic-demo";

interface DemoWorkPackageVisual {
  color: string;
  description: string;
}

export const DEMO_WORK_PACKAGE_VISUALS: Record<
  string,
  DemoWorkPackageVisual
> = {
  grading: {
    color: "#C2410C",
    description: "Illustrative earthwork footprint",
  },
  slab: {
    color: "#1D4ED8",
    description: "Illustrative concrete slab footprint",
  },
  steel: {
    color: "#7E22CE",
    description: "Illustrative structural steel zone",
  },
  roof: {
    color: "#BE185D",
    description: "Illustrative roof coverage area",
  },
  walls: {
    color: "#0F766E",
    description: "Illustrative exterior panel area",
  },
  sprinkler: {
    color: "#15803D",
    description: "Illustrative sprinkler piping zone",
  },
  docks: {
    color: "#A16207",
    description: "Illustrative loading dock area",
  },
  lighting: {
    color: "#4338CA",
    description: "Illustrative high-bay lighting zone",
  },
};

export function createDemoWorkPackageFeatureCollection(
  activeWorkPackageId: string | null,
) {
  const activeId = syntheticDemo.workPackages.some(
    (workPackage) => workPackage.id === activeWorkPackageId,
  )
    ? activeWorkPackageId
    : null;

  return {
    type: "FeatureCollection" as const,
    features: syntheticDemo.workPackages.map((workPackage) => {
      const zone = syntheticDemo.map.features.find(
        (feature) => feature.properties.id === workPackage.subZoneId,
      );
      if (!zone) {
        throw new Error(
          `Missing synthetic map zone for work package: ${workPackage.id}`,
        );
      }

      const visual = DEMO_WORK_PACKAGE_VISUALS[workPackage.id];
      if (!visual) {
        throw new Error(
          `Missing map display metadata for work package: ${workPackage.id}`,
        );
      }

      const active = workPackage.id === activeId;
      return {
        type: "Feature" as const,
        properties: {
          workPackageId: workPackage.id,
          name: workPackage.name,
          color: visual.color,
          description: visual.description,
          active,
          dimmed: activeId !== null && !active,
        },
        geometry: zone.geometry,
      };
    }),
  };
}

export function getDemoPinPopupText(kind: "supervisor" | "outside"): string {
  if (kind === "supervisor") {
    return "SUP01 · Supervisor reference · Inside site perimeter";
  }
  return "Outside-perimeter sample · Flagged for GPS review (outside geofence)";
}
