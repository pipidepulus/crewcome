import { describe, expect, it } from "vitest";
import {
  createDemoWorkPackageFeatureCollection,
  DEMO_WORK_PACKAGE_VISUALS,
  getDemoPinPopupText,
} from "../src/lib/synthetic-demo-map";
import { syntheticDemo } from "../src/lib/synthetic-demo";

describe("synthetic demo map presentation", () => {
  it("provides one unique color and illustrative description for every package", () => {
    const packageIds = syntheticDemo.workPackages.map(
      (workPackage) => workPackage.id,
    );
    const visualIds = Object.keys(DEMO_WORK_PACKAGE_VISUALS).sort();

    expect(visualIds).toEqual([...packageIds].sort());
    expect(new Set(Object.values(DEMO_WORK_PACKAGE_VISUALS).map(
      (visual) => visual.color,
    )).size).toBe(8);

    const zones = createDemoWorkPackageFeatureCollection(null);
    expect(zones.features).toHaveLength(8);
    for (const workPackage of syntheticDemo.workPackages) {
      const feature = zones.features.find(
        (zone) => zone.properties.workPackageId === workPackage.id,
      );
      expect(feature).toBeDefined();
      expect(feature?.properties).toMatchObject({
        name: workPackage.name,
        color: DEMO_WORK_PACKAGE_VISUALS[workPackage.id].color,
        active: false,
        dimmed: false,
      });
      expect(feature?.properties.description).toBeTruthy();
    }
  });

  it("activates the selected zone and dims the other illustrative zones", () => {
    const zones = createDemoWorkPackageFeatureCollection("slab");
    const selected = zones.features.find(
      (zone) => zone.properties.workPackageId === "slab",
    );
    const other = zones.features.find(
      (zone) => zone.properties.workPackageId !== "slab",
    );

    expect(selected?.properties).toMatchObject({
      active: true,
      dimmed: false,
    });
    expect(other?.properties).toMatchObject({
      active: false,
      dimmed: true,
    });
  });

  it("provides the specified synthetic supervisor and outside-sample popup text", () => {
    expect(getDemoPinPopupText("supervisor")).toBe(
      "SUP01 · Supervisor reference · Inside site perimeter",
    );
    expect(getDemoPinPopupText("outside")).toBe(
      "Outside-perimeter sample · Flagged for GPS review (outside geofence)",
    );
  });
});
