import { reconcileLaborHours } from "../services/labor-reconciliation";
import type { WorkerType } from "./worker-types";
type Unit = "CY" | "SF" | "ST" | "LF" | "EA";
type Position = [number, number];
type Polygon = { type: "Polygon"; coordinates: Position[][] };
type ZoneId = "zone-grading" | "zone-slab" | "zone-steel" | "zone-roof" |
  "zone-walls" | "zone-sprinkler" | "zone-docks" | "zone-lighting";

interface WorkPackage {
  id: string;
  name: string;
  unit: Unit;
  plannedQuantity: number;
  targetHours: number;
  primaryWorkerType: WorkerType;
  subZoneId: ZoneId;
  materialEstimate: {
    description: string;
    quantityAtCompletion: number;
    unit: Unit;
    unitPriceUsd: number;
  };
  activityWindow: { startDate: string; endDate: string };
}
interface Actual {
  workPackageId: string;
  workDate: string;
  unit: Unit;
  quantity: number;
  approvedHours: number;
}
interface Person {
  id: string;
  displayName: string;
  role: "admin" | "supervisor" | "worker";
  workerType?: WorkerType;
}
interface Shift {
  personId: string;
  workDate: string;
  checkIn: string;
  checkOut: string;
  approvedHours: number;
  reviewedBy: string;
  approvedAt: string;
  allocatedBy: string;
  allocatedAt: string;
  reason: "Synthetic demo seed";
  allocations: { workPackageId: string; hours: number }[];
  unallocatedHours: number;
}

const rates: Record<WorkerType, number> = {
  general_laborer: 22, heavy_equipment_operator: 30, concrete_finisher: 32,
  ironworker_steel_erector: 36, roofer: 30, exterior_panel_installer: 32,
  fire_sprinkler_fitter: 36, loading_dock_installer: 34,
  electrical_lighting_installer: 34,
};

function rectangle(west: number, south: number, east: number, north: number): Position[] {
  return [[west, south], [east, south], [east, north], [west, north], [west, south]];
}

const site = rectangle(-95.50575968, 29.83996254, -95.50481436, 29.84078746);
const slab = rectangle(-95.50553911, 29.84010003, -95.50490889, 29.84064997);
const wallHole: Position[] = [
  [-95.50552335, 29.84011378], [-95.50552335, 29.84063622],
  [-95.50492465, 29.84063622], [-95.50492465, 29.84011378],
  [-95.50552335, 29.84011378],
];
const sprinklerHole: Position[] = [
  [-95.5054411, 29.84018555], [-95.5054411, 29.84056445],
  [-95.5050069, 29.84056445], [-95.5050069, 29.84018555],
  [-95.5054411, 29.84018555],
];

function feature(id: "site-perimeter" | ZoneId, coordinates: Position[][]): {
  type: "Feature"; properties: { id: string }; geometry: Polygon;
} {
  return { type: "Feature", properties: { id }, geometry: { type: "Polygon", coordinates } };
}

const map = {
  type: "FeatureCollection" as const,
  features: [
    feature("site-perimeter", [site]),
    feature("zone-grading", [site]),
    feature("zone-slab", [slab]),
    feature("zone-steel", [rectangle(-95.50549184, 29.84015502, -95.50495616, 29.84059498)]),
    feature("zone-roof", [slab]),
    feature("zone-walls", [slab, wallHole]),
    feature("zone-sprinkler", [rectangle(-95.50546178, 29.84016751, -95.50498622, 29.84058249), sprinklerHole]),
    feature("zone-docks", [rectangle(-95.50569666, 29.84014127, -95.50553911, 29.84060873)]),
    feature("zone-lighting", [rectangle(-95.50547212, 29.84019457, -95.50497588, 29.84055543)]),
  ],
};

const workPackages: WorkPackage[] = [
  {
    id: "grading",
    name: "Site grading",
    unit: "CY",
    plannedQuantity: 12000,
    targetHours: 480,
    primaryWorkerType: "heavy_equipment_operator",
    subZoneId: "zone-grading",
    materialEstimate: {
      description: "Excavation & compacted fill",
      quantityAtCompletion: 12000,
      unit: "CY",
      unitPriceUsd: 18,
    },
    activityWindow: { startDate: "2026-10-05", endDate: "2026-10-07" },
  },
  {
    id: "slab",
    name: "Concrete slab",
    unit: "SF",
    plannedQuantity: 40000,
    targetHours: 1600,
    primaryWorkerType: "concrete_finisher",
    subZoneId: "zone-slab",
    materialEstimate: {
      description: "4,000 PSI concrete & rebar",
      quantityAtCompletion: 40000,
      unit: "SF",
      unitPriceUsd: 7.5,
    },
    activityWindow: { startDate: "2026-10-13", endDate: "2026-10-16" },
  },
  {
    id: "steel",
    name: "Structural steel erection",
    unit: "ST",
    plannedQuantity: 240,
    targetHours: 2400,
    primaryWorkerType: "ironworker_steel_erector",
    subZoneId: "zone-steel",
    materialEstimate: {
      description: "Structural steel & fasteners",
      quantityAtCompletion: 240,
      unit: "ST",
      unitPriceUsd: 2800,
    },
    activityWindow: { startDate: "2026-10-26", endDate: "2026-10-29" },
  },
  {
    id: "roof",
    name: "Roof installation",
    unit: "SF",
    plannedQuantity: 42000,
    targetHours: 2100,
    primaryWorkerType: "roofer",
    subZoneId: "zone-roof",
    materialEstimate: {
      description: "Metal roof panels & insulation",
      quantityAtCompletion: 42000,
      unit: "SF",
      unitPriceUsd: 6,
    },
    activityWindow: { startDate: "2026-11-02", endDate: "2026-11-05" },
  },
  {
    id: "walls",
    name: "Exterior wall panels",
    unit: "SF",
    plannedQuantity: 24000,
    targetHours: 1200,
    primaryWorkerType: "exterior_panel_installer",
    subZoneId: "zone-walls",
    materialEstimate: {
      description: "Insulated wall panels",
      quantityAtCompletion: 24000,
      unit: "SF",
      unitPriceUsd: 8,
    },
    activityWindow: { startDate: "2026-11-02", endDate: "2026-11-05" },
  },
  {
    id: "sprinkler",
    name: "Main sprinkler piping",
    unit: "LF",
    plannedQuantity: 8000,
    targetHours: 1600,
    primaryWorkerType: "fire_sprinkler_fitter",
    subZoneId: "zone-sprinkler",
    materialEstimate: {
      description: "Schedule 40 sprinkler pipe & fittings",
      quantityAtCompletion: 8000,
      unit: "LF",
      unitPriceUsd: 12,
    },
    activityWindow: { startDate: "2026-11-09", endDate: "2026-11-12" },
  },
  {
    id: "docks",
    name: "Complete loading docks",
    unit: "EA",
    plannedQuantity: 6,
    targetHours: 240,
    primaryWorkerType: "loading_dock_installer",
    subZoneId: "zone-docks",
    materialEstimate: {
      description: "Dock levelers & bumpers",
      quantityAtCompletion: 6,
      unit: "EA",
      unitPriceUsd: 12000,
    },
    activityWindow: { startDate: "2026-11-09", endDate: "2026-11-11" },
  },
  {
    id: "lighting",
    name: "High-bay light fixtures",
    unit: "EA",
    plannedQuantity: 240,
    targetHours: 480,
    primaryWorkerType: "electrical_lighting_installer",
    subZoneId: "zone-lighting",
    materialEstimate: {
      description: "LED high-bay fixtures",
      quantityAtCompletion: 240,
      unit: "EA",
      unitPriceUsd: 275,
    },
    activityWindow: { startDate: "2026-11-16", endDate: "2026-11-19" },
  },
];

const dailyRows: [string, string, number, number][] = [
  ["grading", "2026-10-05", 4000, 170], ["grading", "2026-10-06", 3600, 150], ["grading", "2026-10-07", 4400, 160],
  ["slab", "2026-10-13", 8000, 320], ["slab", "2026-10-14", 10000, 380], ["slab", "2026-10-15", 10000, 390], ["slab", "2026-10-16", 12000, 410],
  ["steel", "2026-10-26", 60, 620], ["steel", "2026-10-27", 60, 600], ["steel", "2026-10-28", 60, 610], ["steel", "2026-10-29", 60, 620],
  ["roof", "2026-11-02", 10000, 520], ["roof", "2026-11-03", 10000, 520], ["roof", "2026-11-04", 10000, 530], ["roof", "2026-11-05", 12000, 600],
  ["walls", "2026-11-02", 6000, 280], ["walls", "2026-11-03", 6000, 300], ["walls", "2026-11-04", 6000, 300], ["walls", "2026-11-05", 6000, 320],
  ["sprinkler", "2026-11-09", 2000, 420], ["sprinkler", "2026-11-10", 2000, 400], ["sprinkler", "2026-11-11", 2000, 390], ["sprinkler", "2026-11-12", 2000, 390],
  ["docks", "2026-11-09", 2, 90], ["docks", "2026-11-10", 2, 80], ["docks", "2026-11-11", 2, 90],
  ["lighting", "2026-11-16", 60, 130], ["lighting", "2026-11-17", 60, 120], ["lighting", "2026-11-18", 60, 120], ["lighting", "2026-11-19", 60, 110],
];
const dailyActuals: Actual[] = dailyRows.map(([workPackageId, workDate, quantity, approvedHours]) => ({
  workPackageId, workDate, quantity, approvedHours,
  unit: workPackages.find((p) => p.id === workPackageId)!.unit,
}));

function workers(prefix: string, label: string, count: number, workerType: WorkerType): Person[] {
  return Array.from({ length: count }, (_, index) => {
    const number = String(index + 1).padStart(2, "0");
    return { id: `${prefix}${number}`, displayName: `Demo ${label} ${number}`, role: "worker", workerType };
  });
}
const roster: Person[] = [
  { id: "SUP01", displayName: "Demo Supervisor 01", role: "supervisor", workerType: "general_laborer" },
  ...workers("GL", "General Laborer", 18, "general_laborer"),
  ...workers("EQ", "Equipment Operator", 14, "heavy_equipment_operator"),
  ...workers("CF", "Concrete Finisher", 33, "concrete_finisher"),
  ...workers("ST", "Steel Erector", 50, "ironworker_steel_erector"),
  ...workers("RF", "Roofer", 48, "roofer"),
  ...workers("WP", "Panel Installer", 26, "exterior_panel_installer"),
  ...workers("SP", "Sprinkler Fitter", 34, "fire_sprinkler_fitter"),
  ...workers("DK", "Dock Installer", 8, "loading_dock_installer"),
  ...workers("EL", "Lighting Installer", 11, "electrical_lighting_installer"),
  { id: "ADM01", displayName: "Demo Admin 01", role: "admin" },
];

// These fixed dates are on opposite sides of the 2026 Chicago DST transition.
function chicagoInstant(date: string, hour: number, minute = 0): string {
  const offset = date < "2026-11-01" ? 5 : 6;
  return new Date(Date.parse(`${date}T00:00:00.000Z`) + ((hour + offset) * 60 + minute) * 60000).toISOString();
}

function createShifts(): Shift[] {
  const shifts: Shift[] = [];
  const dates = [...new Set(dailyActuals.map((a) => a.workDate))].sort();
  for (const workDate of dates) {
    const day = new Map<string, Shift>();
    for (const actual of dailyActuals.filter((a) => a.workDate === workDate)) {
      const pkg = workPackages.find((p) => p.id === actual.workPackageId)!;
      for (const [type, minutes] of [
        ["general_laborer", actual.approvedHours * 12],
        [pkg.primaryWorkerType, actual.approvedHours * 48],
      ] as [WorkerType, number][]) {
        let remaining = minutes;
        for (const person of roster.filter((p) => p.workerType === type)) {
          if (remaining === 0) break;
          let shift = day.get(person.id);
          const used = shift ? shift.approvedHours * 60 : 0;
          const assigned = Math.min(600 - used, remaining);
          if (assigned <= 0) continue;
          if (!shift) {
            const actor = person.role === "supervisor" ? "ADM01" : "SUP01";
            shift = {
              personId: person.id, workDate, checkIn: chicagoInstant(workDate, 7),
              checkOut: "", approvedHours: 0, reviewedBy: actor, approvedAt: chicagoInstant(workDate, 17, 5),
              allocatedBy: actor, allocatedAt: chicagoInstant(workDate, 17, 10),
              reason: "Synthetic demo seed", allocations: [], unallocatedHours: 0,
            };
            day.set(person.id, shift);
          }
          shift.allocations.push({ workPackageId: pkg.id, hours: assigned / 60 });
          shift.approvedHours = (used + assigned) / 60;
          remaining -= assigned;
        }
        if (remaining !== 0) throw new Error("Synthetic roster capacity exceeded");
      }
    }
    for (const shift of day.values()) {
      shift.checkOut = new Date(Date.parse(shift.checkIn) + shift.approvedHours * 3600000).toISOString();
      const result = reconcileLaborHours(shift.approvedHours * 3600000, shift.allocations.map((a) => ({
        workPackageId: a.workPackageId, durationMs: a.hours * 3600000,
      })));
      shift.unallocatedHours = result.unallocatedMs / 3600000;
      shifts.push(shift);
    }
  }
  return shifts;
}

/** In-memory illustrations only: IDs are not Clerk identities and no records are persisted. */
export const syntheticDemo = {
  kind: "synthetic" as const,
  isDemoSeed: true as const,
  name: "Synthetic 40,000 SF Distribution Warehouse",
  timeZone: "America/Chicago",
  referencePoint: [-95.505224, 29.840375] as Position,
  supervisorId: "SUP01",
  gpsAccuracyThresholdMeters: 50,
  assignedWorkerIds: roster.filter((p) => p.role === "worker").map((p) => p.id),
  rates,
  ratesEffectiveAt: "2026-10-01T05:00:00.000Z",
  map,
  workPackages,
  dailyActuals,
  roster,
  shifts: createShifts(),
  gpsExamples: [
    { source: "production" as const, personId: "EL01", workDate: "2026-11-19", lat: 29.840375, lng: -95.505224, accuracyMeters: 10, status: "VERIFIED_IN_ZONE" as const },
    { source: "attendance" as const, personId: "SUP01", workDate: "2026-11-19", lat: 29.840375, lng: -95.505224, accuracyMeters: 78, status: "LOW_GPS_ACCURACY" as const },
    { source: "production" as const, personId: "GL02", workDate: "2026-11-19", lat: 29.840907, lng: -95.505224, accuracyMeters: 10, status: "OUTSIDE_PERIMETER" as const, workerNote: "Synthetic delivery staging outside the perimeter." },
  ],
};
