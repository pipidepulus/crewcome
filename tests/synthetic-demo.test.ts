import { describe, expect, it } from "vitest";
import { syntheticDemo } from "../src/lib/synthetic-demo";
import { reconcileLaborHours } from "../src/services/labor-reconciliation";

describe("synthetic warehouse fixture", () => {
  it("reconciles daily production, package hours and rate-based costs without mixing units", () => {
    let hours = 0;
    let targetHours = 0;
    let cost = 0;
    let targetCost = 0;
    const expectedHours = [480, 1500, 2450, 2170, 1200, 1600, 260, 480];
    const expectedCosts = [13632, 45000, 81340, 61628, 36000, 53120, 8216, 15168];
    for (const [index, workPackage] of syntheticDemo.workPackages.entries()) {
      const actuals = syntheticDemo.dailyActuals.filter((a) => a.workPackageId === workPackage.id);
      expect(actuals.every((a) => a.unit === workPackage.unit)).toBe(true);
      expect(actuals.reduce((sum, a) => sum + a.quantity, 0)).toBe(workPackage.plannedQuantity);
      const packageHours = actuals.reduce((sum, a) => sum + a.approvedHours, 0);
      const rate = 0.2 * syntheticDemo.rates.general_laborer +
        0.8 * syntheticDemo.rates[workPackage.primaryWorkerType];
      expect(packageHours).toBe(expectedHours[index]);
      expect(packageHours * rate).toBeCloseTo(expectedCosts[index]);
      hours += packageHours;
      targetHours += workPackage.targetHours;
      cost += packageHours * rate;
      targetCost += workPackage.targetHours * rate;
    }
    expect(hours).toBe(10140);
    expect(targetHours).toBe(10100);
    expect(cost).toBeCloseTo(314104);
    expect(targetCost).toBeCloseTo(312824);
    expect(new Set(syntheticDemo.workPackages.map((p) => p.unit))).toEqual(new Set(["CY", "SF", "ST", "LF", "EA"]));
  });

  it("anchors the illustrative site and GPS examples at the requested location", () => {
    expect(syntheticDemo.referencePoint).toEqual([-95.505224, 29.840375]);
    expect(syntheticDemo.timeZone).toBe("America/Chicago");
    expect(syntheticDemo.supervisorId).toBe("SUP01");

    const perimeter = syntheticDemo.map.features.find(
      (feature) => feature.properties.id === "site-perimeter",
    )!.geometry.coordinates[0];
    expect(perimeter[0]).toEqual([-95.50575968, 29.83996254]);
    expect(perimeter[2]).toEqual([-95.50481436, 29.84078746]);
    expect(syntheticDemo.gpsExamples[0]).toMatchObject({
      lng: -95.505224,
      lat: 29.840375,
    });
    expect(syntheticDemo.gpsExamples[2]).toMatchObject({
      lng: -95.505224,
      lat: 29.840907,
    });
  });

  it("maps closed, correctly ordered polygons to packages and preserves corridor holes", () => {
    const zones = syntheticDemo.map.features;
    const ids = zones.map((feature) => feature.properties.id);
    expect(new Set(ids).size).toBe(9);
    expect(syntheticDemo.workPackages.map((p) => p.subZoneId).sort()).toEqual(ids.filter((id) => id !== "site-perimeter").sort());
    for (const feature of zones) {
      for (const ring of feature.geometry.coordinates) {
        expect(ring[0]).toEqual(ring[ring.length - 1]);
        for (const [lng, lat] of ring) {
          expect(lng).toBeGreaterThan(-95.51);
          expect(lng).toBeLessThan(-95.5);
          expect(lat).toBeGreaterThan(29.83);
          expect(lat).toBeLessThan(29.85);
        }
      }
    }
    const slab = zones.find((f) => f.properties.id === "zone-slab")!.geometry.coordinates[0];
    const widthFeet = (slab[1][0] - slab[0][0]) * 111320 * Math.cos(29.840375 * Math.PI / 180) * 3.28084;
    const heightFeet = (slab[2][1] - slab[1][1]) * 110574 * 3.28084;
    expect(widthFeet * heightFeet).toBeGreaterThan(39000);
    expect(widthFeet * heightFeet).toBeLessThan(41000);
    expect(zones.find((f) => f.properties.id === "zone-walls")!.geometry.coordinates).toHaveLength(2);
    expect(zones.find((f) => f.properties.id === "zone-sprinkler")!.geometry.coordinates).toHaveLength(2);
    const perimeter = zones.find((f) => f.properties.id === "site-perimeter")!.geometry.coordinates[0];
    const docks = zones.find((f) => f.properties.id === "zone-docks")!.geometry.coordinates[0];
    expect(perimeter[0][0]).toBeLessThan(docks[0][0]);
    expect(docks[1][0]).toBeCloseTo(slab[0][0], 8);
    expect(perimeter[1][0]).toBeGreaterThan(slab[1][0]);
    expect(perimeter[0][1]).toBeLessThan(slab[0][1]);
    expect(perimeter[2][1]).toBeGreaterThan(slab[2][1]);
  });

  it("generates individual shifts, allocations, approvals and costs from daily actuals", () => {
    const { roster, shifts, dailyActuals, workPackages, rates } = syntheticDemo;
    expect(roster.filter((p) => p.role === "worker")).toHaveLength(242);
    expect(roster.filter((p) => p.role === "supervisor")).toHaveLength(1);
    expect(new Set(roster.map((p) => p.id)).size).toBe(roster.length);
    const byId = new Map(roster.map((p) => [p.id, p]));
    for (const shift of shifts) {
      const person = byId.get(shift.personId)!;
      expect(person.role).not.toBe("admin");
      expect(shift.reviewedBy).toBe(person.role === "supervisor" ? "ADM01" : "SUP01");
      expect(shift.allocatedBy).toBe(shift.reviewedBy);
      expect((Date.parse(shift.checkOut) - Date.parse(shift.checkIn)) / 3600000).toBe(shift.approvedHours);
      expect(shift.approvedHours).toBeGreaterThan(0);
      expect(shift.approvedHours).toBeLessThanOrEqual(10);
      const reconciled = reconcileLaborHours(shift.approvedHours * 3600000, shift.allocations.map((a) => ({
        workPackageId: a.workPackageId, durationMs: a.hours * 3600000,
      })));
      expect(reconciled.unallocatedMs).toBe(0);
    }
    expect(new Set(shifts.map((s) => `${s.workDate}:${s.personId}`)).size).toBe(shifts.length);
    for (const actual of dailyActuals) {
      const packageShifts = shifts.filter((s) => s.workDate === actual.workDate);
      const allocations = packageShifts.flatMap((shift) => shift.allocations
        .filter((a) => a.workPackageId === actual.workPackageId)
        .map((a) => ({ hours: a.hours, person: byId.get(shift.personId)! })));
      const pkg = workPackages.find((p) => p.id === actual.workPackageId)!;
      expect(allocations.reduce((sum, a) => sum + a.hours, 0)).toBeCloseTo(actual.approvedHours);
      expect(allocations.filter((a) => a.person.workerType === "general_laborer").reduce((sum, a) => sum + a.hours, 0)).toBeCloseTo(actual.approvedHours * 0.2);
      expect(allocations.filter((a) => a.person.workerType === pkg.primaryWorkerType).reduce((sum, a) => sum + a.hours, 0)).toBeCloseTo(actual.approvedHours * 0.8);
      expect(allocations.reduce((sum, a) => sum + a.hours * rates[a.person.workerType!], 0))
        .toBeCloseTo(actual.approvedHours * (0.2 * rates.general_laborer + 0.8 * rates[pkg.primaryWorkerType]));
    }
    expect(shifts.find((s) => s.personId === "GL18" && s.workDate === "2026-11-05")?.approvedHours).toBe(4);
    expect(shifts.find((s) => s.personId === "GL10" && s.workDate === "2026-11-02")?.allocations)
      .toEqual([{ workPackageId: "roof", hours: 4 }, { workPackageId: "walls", hours: 6 }]);
    expect(shifts.find((s) => s.personId === "SUP01" && s.workDate === "2026-10-05")?.checkIn).toBe("2026-10-05T12:00:00.000Z");
    expect(shifts.find((s) => s.personId === "SUP01" && s.workDate === "2026-11-05")?.checkIn).toBe("2026-11-05T13:00:00.000Z");
    expect(shifts.find((s) => s.personId === "SUP01" && s.workDate === "2026-11-05")?.approvedAt).toBe("2026-11-05T23:05:00.000Z");
  });

  it("labels examples synthetic and includes distinct GPS review examples", () => {
    expect(syntheticDemo.kind).toBe("synthetic");
    expect(syntheticDemo.isDemoSeed).toBe(true);
    expect(syntheticDemo.gpsAccuracyThresholdMeters).toBe(50);
    expect(syntheticDemo.gpsExamples.map((p) => p.status)).toEqual(["VERIFIED_IN_ZONE", "LOW_GPS_ACCURACY", "OUTSIDE_PERIMETER"]);
    expect(syntheticDemo.gpsExamples[1].accuracyMeters).toBeGreaterThan(50);
    expect(syntheticDemo.gpsExamples[2].workerNote).toBeTruthy();
    const perimeter = syntheticDemo.map.features.find((f) => f.properties.id === "site-perimeter")!.geometry.coordinates[0];
    const inside = (p: { lat: number; lng: number }) =>
      p.lng >= perimeter[0][0] && p.lng <= perimeter[1][0] &&
      p.lat >= perimeter[0][1] && p.lat <= perimeter[2][1];
    expect(syntheticDemo.gpsExamples.map(inside)).toEqual([true, true, false]);
  });

  it("associates GPS samples with people working on the latest fixture date", () => {
    expect(syntheticDemo.gpsExamples.map(({ personId, workDate }) => ({
      personId,
      workDate,
    }))).toEqual([
      { personId: "EL01", workDate: "2026-11-19" },
      { personId: "SUP01", workDate: "2026-11-19" },
      { personId: "GL02", workDate: "2026-11-19" },
    ]);

    const latestShiftPersonIds = new Set(
      syntheticDemo.shifts
        .filter(({ workDate }) => workDate === "2026-11-19")
        .map(({ personId }) => personId),
    );
    expect(
      syntheticDemo.gpsExamples.every(({ personId }) =>
        latestShiftPersonIds.has(personId),
      ),
    ).toBe(true);
  });
});
