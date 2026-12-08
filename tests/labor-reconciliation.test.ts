import { expect, test } from "vitest";
import { reconcileLaborHours } from "../src/services/labor-reconciliation";

test("keeps approved time not assigned to a package unallocated", () => {
  expect(
    reconcileLaborHours(8 * 3_600_000, [
      { workPackageId: "slab", durationMs: 5 * 3_600_000 },
      { workPackageId: "steel", durationMs: 90 * 60_000 },
    ]),
  ).toEqual({ allocatedMs: 6.5 * 3_600_000, unallocatedMs: 1.5 * 3_600_000 });
});

test("preserves sub-minute precision when approved time increases", () => {
  expect(
    reconcileLaborHours(247.5 * 60_000, [
      { workPackageId: "slab", durationMs: 240 * 60_000 },
    ]),
  ).toEqual({ allocatedMs: 240 * 60_000, unallocatedMs: 7.5 * 60_000 });
});

test("rejects a reduced approval below assigned time", () => {
  expect(
    () =>
      reconcileLaborHours(3 * 3_600_000, [
        { workPackageId: "slab", durationMs: 4 * 3_600_000 },
      ]),
  ).toThrow(/exceed approved time/);
});

test("rejects malformed or duplicate package allocations", () => {
  expect(() => reconcileLaborHours(-1, [])).toThrow(/non-negative safe integer/);
  expect(
    () =>
      reconcileLaborHours(10, [
        { workPackageId: "slab", durationMs: 5 },
        { workPackageId: "slab", durationMs: 5 },
      ]),
  ).toThrow(/duplicate work package/);
});
