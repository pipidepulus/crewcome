import { describe, expect, it } from "vitest";
import {
  calculateSyntheticWorkPackageCosts,
  getSyntheticDemoDashboard,
} from "../src/lib/synthetic-demo-dashboard";

describe("synthetic demo cost estimates", () => {
  it("scales labor and material consumption with progress and zeroes pending work", () => {
    const materialEstimate = {
      description: "Concrete slab assembly",
      quantityAtCompletion: 100,
      unit: "SF" as const,
      unitPriceUsd: 7.5,
    };

    const pending = calculateSyntheticWorkPackageCosts({
      progressRatio: 0,
      fullLaborHours: 200,
      primaryWorkerType: "concrete_finisher",
      materialEstimate,
    });
    expect(pending).toMatchObject({
      laborHours: 0,
      laborCostUsd: 0,
      material: { quantityUsed: 0 },
      materialsSpentUsd: 0,
      directCostUsd: 0,
    });

    const inProgress = calculateSyntheticWorkPackageCosts({
      progressRatio: 0.25,
      fullLaborHours: 200,
      primaryWorkerType: "concrete_finisher",
      materialEstimate,
    });
    expect(inProgress).toMatchObject({
      laborHours: 50,
      blendedLaborRateUsd: 30,
      laborCostUsd: 1500,
      material: { quantityUsed: 25, unit: "SF" },
      materialsSpentUsd: 187.5,
      directCostUsd: 1687.5,
    });
  });

  it("sums work-package labor, materials, and direct costs from the package rows", () => {
    const dashboard = getSyntheticDemoDashboard();
    const totals = dashboard.workPackages.reduce(
      (sum, workPackage) => ({
        laborHours: sum.laborHours + workPackage.laborHours,
        laborCostUsd: sum.laborCostUsd + workPackage.laborCostUsd,
        materialsSpentUsd:
          sum.materialsSpentUsd + workPackage.materialsSpentUsd,
        directCostUsd: sum.directCostUsd + workPackage.directCostUsd,
      }),
      {
        laborHours: 0,
        laborCostUsd: 0,
        materialsSpentUsd: 0,
        directCostUsd: 0,
      },
    );

    expect(dashboard.workPackages).toHaveLength(8);
    for (const workPackage of dashboard.workPackages) {
      expect(workPackage.directCostUsd).toBe(
        workPackage.laborCostUsd + workPackage.materialsSpentUsd,
      );
    }
    expect(totals).toEqual(dashboard.workPackageTotals);
    expect(dashboard.workPackageTotals).toEqual({
      laborHours: 10140,
      laborCostUsd: 314104,
      materialsSpentUsd: 1866000,
      directCostUsd: 2180104,
    });
  });

  it("calculates today's worker costs from approved hours and fixture rates", () => {
    const dashboard = getSyntheticDemoDashboard();
    const totalHours = dashboard.attendance.reduce(
      (sum, shift) => sum + shift.approvedHours,
      0,
    );
    const totalCost = dashboard.attendance.reduce(
      (sum, shift) => sum + shift.estimatedLaborCostUsd,
      0,
    );

    for (const shift of dashboard.attendance) {
      expect(shift.estimatedLaborCostUsd).toBe(
        shift.approvedHours * shift.hourlyRateUsd,
      );
    }
    expect(totalHours).toBe(110);
    expect(dashboard.hoursWorked).toBe(totalHours);
    expect(totalCost).toBe(3476);
    expect(dashboard.todayLaborCostUsd).toBe(totalCost);
  });
});
