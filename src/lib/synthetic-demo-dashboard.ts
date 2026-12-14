import { validateGpsSubmission, type GpsValidationResult } from "./geo-validation";
import { syntheticDemo } from "./synthetic-demo";
import type { WorkerType } from "./worker-types";

const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;
const USD_CENTS_PER_DOLLAR = 100;
const GENERAL_LABOR_SHARE = 0.2;
const PRIMARY_WORKER_SHARE = 0.8;

type MaterialEstimate =
  (typeof syntheticDemo.workPackages)[number]["materialEstimate"];

function roundToTwoDecimals(value: number): number {
  return Math.round((value + Number.EPSILON) * USD_CENTS_PER_DOLLAR) /
    USD_CENTS_PER_DOLLAR;
}

function toCents(valueUsd: number): number {
  return Math.round((valueUsd + Number.EPSILON) * USD_CENTS_PER_DOLLAR);
}

export function calculateSyntheticWorkPackageCosts({
  progressRatio,
  fullLaborHours,
  primaryWorkerType,
  materialEstimate,
}: {
  progressRatio: number;
  fullLaborHours: number;
  primaryWorkerType: WorkerType;
  materialEstimate: MaterialEstimate;
}) {
  if (!Number.isFinite(progressRatio) || progressRatio < 0 || progressRatio > 1) {
    throw new RangeError("Synthetic work-package progress must be between 0 and 1");
  }
  if (!Number.isFinite(fullLaborHours) || fullLaborHours < 0) {
    throw new RangeError("Synthetic work-package labor hours must be non-negative");
  }
  if (
    !Number.isFinite(materialEstimate.quantityAtCompletion) ||
    materialEstimate.quantityAtCompletion < 0 ||
    !Number.isFinite(materialEstimate.unitPriceUsd) ||
    materialEstimate.unitPriceUsd < 0
  ) {
    throw new RangeError("Synthetic material estimate values must be non-negative");
  }

  const blendedLaborRateUsd = roundToTwoDecimals(
    syntheticDemo.rates.general_laborer * GENERAL_LABOR_SHARE +
      syntheticDemo.rates[primaryWorkerType] * PRIMARY_WORKER_SHARE,
  );
  const laborHours = roundToTwoDecimals(fullLaborHours * progressRatio);
  const laborCostUsd = toCents(laborHours * blendedLaborRateUsd) /
    USD_CENTS_PER_DOLLAR;
  const quantityUsed = roundToTwoDecimals(
    materialEstimate.quantityAtCompletion * progressRatio,
  );
  const materialsSpentUsd = toCents(
    quantityUsed * materialEstimate.unitPriceUsd,
  ) / USD_CENTS_PER_DOLLAR;
  const directCostUsd =
    (toCents(laborCostUsd) + toCents(materialsSpentUsd)) /
    USD_CENTS_PER_DOLLAR;

  return {
    laborHours,
    blendedLaborRateUsd,
    laborCostUsd,
    material: {
      description: materialEstimate.description,
      quantityUsed,
      unit: materialEstimate.unit,
      unitPriceUsd: materialEstimate.unitPriceUsd,
    },
    materialsSpentUsd,
    directCostUsd,
  };
}

export type SyntheticWorkPackageStatus =
  | "Completed"
  | "In progress"
  | "Pending";

export interface SyntheticWorkPackageProgress {
  id: string;
  name: string;
  unit: string;
  plannedQuantity: number;
  actualQuantity: number;
  progressPercent: number;
  status: SyntheticWorkPackageStatus;
  laborHours: number;
  blendedLaborRateUsd: number;
  laborCostUsd: number;
  material: {
    description: string;
    quantityUsed: number;
    unit: string;
    unitPriceUsd: number;
  };
  materialsSpentUsd: number;
  directCostUsd: number;
}

export interface SyntheticDemoGpsSample {
  source: "production" | "attendance";
  personId: string;
  workDate: string;
  lat: number;
  lng: number;
  accuracyMeters: number;
  workerNote?: string;
  personDisplayName: string;
  flags: GpsValidationResult["flags"];
  status: GpsValidationResult["status"];
}

export interface SyntheticDemoAttendanceRow {
  personId: string;
  displayName: string;
  role: "Supervisor" | "Worker";
  checkIn: string;
  checkOut: string | null;
  approvedHours: number;
  hourlyRateUsd: number;
  estimatedLaborCostUsd: number;
  unallocatedHours: number;
  allocations: Array<{
    workPackageId: string;
    workPackageName: string;
    hours: number;
  }>;
  gpsStatus: GpsValidationResult["status"] | null;
}

export interface SyntheticWorkPackageTotals {
  laborHours: number;
  laborCostUsd: number;
  materialsSpentUsd: number;
  directCostUsd: number;
}

export function getSyntheticDemoDashboard() {
  const workDates = [
    ...syntheticDemo.dailyActuals.map(({ workDate }) => workDate),
    ...syntheticDemo.shifts.map(({ workDate }) => workDate),
  ].sort();
  const snapshotDate = workDates.at(-1);
  if (!snapshotDate) {
    throw new Error("Synthetic demo fixture has no work dates");
  }

  const sitePerimeter = syntheticDemo.map.features.find(
    (feature) => feature.properties.id === "site-perimeter",
  );
  if (!sitePerimeter || sitePerimeter.geometry.type !== "Polygon") {
    throw new Error("Synthetic demo site perimeter is missing");
  }

  const workPackagesById = new Map(
    syntheticDemo.workPackages.map((workPackage) => [
      workPackage.id,
      workPackage,
    ]),
  );
  const rosterById = new Map(
    syntheticDemo.roster.map((person) => [person.id, person]),
  );
  const quantitiesByPackageId = new Map(
    syntheticDemo.workPackages.map(({ id }) => [id, 0]),
  );
  const fullLaborHoursByPackageId = new Map(
    syntheticDemo.workPackages.map(({ id }) => [id, 0]),
  );

  for (const actual of syntheticDemo.dailyActuals) {
    if (actual.workDate > snapshotDate) continue;

    const workPackage = workPackagesById.get(actual.workPackageId);
    if (!workPackage) {
      throw new Error(
        `Synthetic actual references unknown work package: ${actual.workPackageId}`,
      );
    }
    if (actual.unit !== workPackage.unit) {
      throw new Error(
        `Synthetic actual unit does not match work package: ${actual.workPackageId}`,
      );
    }
    if (
      !Number.isFinite(actual.quantity) ||
      actual.quantity < 0 ||
      !Number.isFinite(actual.approvedHours) ||
      actual.approvedHours < 0
    ) {
      throw new RangeError(
        `Synthetic actual has invalid quantity or labor hours: ${actual.workPackageId}`,
      );
    }

    quantitiesByPackageId.set(
      actual.workPackageId,
      (quantitiesByPackageId.get(actual.workPackageId) ?? 0) + actual.quantity,
    );
    fullLaborHoursByPackageId.set(
      actual.workPackageId,
      (fullLaborHoursByPackageId.get(actual.workPackageId) ?? 0) +
        actual.approvedHours,
    );
  }

  const workPackages: SyntheticWorkPackageProgress[] =
    syntheticDemo.workPackages.map((workPackage) => {
      if (workPackage.plannedQuantity <= 0) {
        throw new Error(
          `Synthetic work package has invalid planned quantity: ${workPackage.id}`,
        );
      }

      const actualQuantity = quantitiesByPackageId.get(workPackage.id);
      if (actualQuantity === undefined) {
        throw new Error(
          `Synthetic work package quantity is missing: ${workPackage.id}`,
        );
      }

      const fullLaborHours = fullLaborHoursByPackageId.get(workPackage.id);
      if (fullLaborHours === undefined) {
        throw new Error(
          `Synthetic work package labor hours are missing: ${workPackage.id}`,
        );
      }

      const progressRatio = Math.min(
        actualQuantity / workPackage.plannedQuantity,
        1,
      );
      const progressPercent =
        Math.round(
          progressRatio * 100 * 10,
        ) / 10;
      const status: SyntheticWorkPackageStatus =
        actualQuantity >= workPackage.plannedQuantity
          ? "Completed"
          : actualQuantity > 0
            ? "In progress"
            : "Pending";
      const costs = calculateSyntheticWorkPackageCosts({
        progressRatio,
        fullLaborHours,
        primaryWorkerType: workPackage.primaryWorkerType,
        materialEstimate: workPackage.materialEstimate,
      });

      return {
        id: workPackage.id,
        name: workPackage.name,
        unit: workPackage.unit,
        plannedQuantity: workPackage.plannedQuantity,
        actualQuantity,
        progressPercent,
        status,
        ...costs,
      };
    });

  const laborCostCents = workPackages.reduce(
    (total, workPackage) => total + toCents(workPackage.laborCostUsd),
    0,
  );
  const materialsSpentCents = workPackages.reduce(
    (total, workPackage) => total + toCents(workPackage.materialsSpentUsd),
    0,
  );
  const directCostCents = workPackages.reduce(
    (total, workPackage) => total + toCents(workPackage.directCostUsd),
    0,
  );
  const workPackageTotals: SyntheticWorkPackageTotals = {
    laborHours: roundToTwoDecimals(
      workPackages.reduce((total, workPackage) => total + workPackage.laborHours, 0),
    ),
    laborCostUsd: laborCostCents / USD_CENTS_PER_DOLLAR,
    materialsSpentUsd: materialsSpentCents / USD_CENTS_PER_DOLLAR,
    directCostUsd: directCostCents / USD_CENTS_PER_DOLLAR,
  };

  const completedWorkPackages = workPackages.filter(
    ({ status }) => status === "Completed",
  ).length;
  const inProgressWorkPackages = workPackages.filter(
    ({ status }) => status === "In progress",
  ).length;
  const pendingWorkPackages = workPackages.filter(
    ({ status }) => status === "Pending",
  ).length;
  if (workPackages.length === 0) {
    throw new Error("Synthetic demo fixture has no work packages");
  }

  const gpsSamples: SyntheticDemoGpsSample[] = syntheticDemo.gpsExamples
    .filter(({ workDate }) => workDate === snapshotDate)
    .map((example) => {
      const person = rosterById.get(example.personId);
      if (!person) {
        throw new Error(
          `Synthetic GPS sample references unknown person: ${example.personId}`,
        );
      }

      const result = validateGpsSubmission({
        lng: example.lng,
        lat: example.lat,
        accuracyMeters: example.accuracyMeters,
        deviceCapturedAt: new Date(`${example.workDate}T12:00:00.000Z`),
        zonePolygon: sitePerimeter.geometry,
        thresholdMeters: syntheticDemo.gpsAccuracyThresholdMeters,
      });
      if (example.status !== result.status) {
        throw new Error(
          `Synthetic GPS status does not match validation for ${example.personId}`,
        );
      }

      return {
        ...example,
        personDisplayName: person.displayName,
        flags: result.flags,
        status: result.status,
      };
    });

  const gpsSamplesByPersonId = new Map(
    gpsSamples.map((sample) => [sample.personId, sample]),
  );
  const shifts = syntheticDemo.shifts.filter(
    ({ workDate }) => workDate === snapshotDate,
  );
  const attendance: SyntheticDemoAttendanceRow[] = shifts.map((shift) => {
    const person = rosterById.get(shift.personId);
    if (!person) {
      throw new Error(
        `Synthetic shift references unknown person: ${shift.personId}`,
      );
    }

    const allocations = shift.allocations.map((allocation) => {
      const workPackage = workPackagesById.get(allocation.workPackageId);
      if (!workPackage) {
        throw new Error(
          `Synthetic allocation references unknown work package: ${allocation.workPackageId}`,
        );
      }

      return {
        workPackageId: workPackage.id,
        workPackageName: workPackage.name,
        hours: allocation.hours,
      };
    });
    const approvedHoursMs = Math.round(
      shift.approvedHours * MILLISECONDS_PER_HOUR,
    );
    if (!Number.isSafeInteger(approvedHoursMs) || approvedHoursMs < 0) {
      throw new RangeError(
        `Synthetic shift has invalid approved hours: ${shift.personId}`,
      );
    }
    if (!person.workerType) {
      throw new Error(
        `Synthetic shift person has no worker type for labor costing: ${shift.personId}`,
      );
    }
    const hourlyRateUsd = syntheticDemo.rates[person.workerType];
    if (!Number.isFinite(hourlyRateUsd) || hourlyRateUsd < 0) {
      throw new RangeError(
        `Synthetic worker has an invalid hourly rate: ${shift.personId}`,
      );
    }

    return {
      personId: person.id,
      displayName: person.displayName,
      role: person.role === "supervisor" ? "Supervisor" : "Worker",
      checkIn: shift.checkIn,
      checkOut: shift.checkOut || null,
      approvedHours: shift.approvedHours,
      hourlyRateUsd,
      estimatedLaborCostUsd:
        toCents(shift.approvedHours * hourlyRateUsd) /
        USD_CENTS_PER_DOLLAR,
      unallocatedHours: shift.unallocatedHours,
      allocations,
      gpsStatus: gpsSamplesByPersonId.get(person.id)?.status ?? null,
    };
  });
  const todayLaborCostUsd =
    attendance.reduce(
      (total, shift) => total + toCents(shift.estimatedLaborCostUsd),
      0,
    ) / USD_CENTS_PER_DOLLAR;
  const approvedHoursMs = attendance.reduce(
    (total, shift) =>
      total + Math.round(shift.approvedHours * MILLISECONDS_PER_HOUR),
    0,
  );

  const attendanceGpsSamples = gpsSamples.filter(
    ({ source }) => source === "attendance",
  );
  const gpsCheckIns = {
    total: attendanceGpsSamples.length,
    verified: attendanceGpsSamples.filter(
      ({ status }) => status === "VERIFIED_IN_ZONE",
    ).length,
    flagged: attendanceGpsSamples.filter(({ flags }) => flags.length > 0)
      .length,
  };

  return {
    snapshotDate,
    overallProjectProgressPercent:
      (completedWorkPackages / workPackages.length) * 100,
    workPackageCounts: {
      completed: completedWorkPackages,
      inProgress: inProgressWorkPackages,
      pending: pendingWorkPackages,
      total: workPackages.length,
    },
    workPackages,
    workPackageTotals,
    hoursWorked: approvedHoursMs / MILLISECONDS_PER_HOUR,
    todayLaborCostUsd,
    attendance,
    gpsCheckIns,
    gpsSamples,
  };
}
