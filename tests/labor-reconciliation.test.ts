import { expect, test } from "vitest";
import { planDailyLaborChange, reconcileLaborHours } from "../src/services/labor-reconciliation";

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

test("keeps an approval increase unallocated and records the change without mutating input", () => {
  const previous = {
    approvedMs: 4_000,
    allocations: [{ workPackageId: "slab", durationMs: 3_000 }],
    unallocatedMs: 1_000,
  };
  const result = planDailyLaborChange({
    workDate: "2026-11-05",
    previous,
    change: { kind: "approval", approvedMs: 8_000 },
    actorId: "supervisor",
    reason: "Corrected shift",
    at: new Date("2026-11-05T18:00:00Z"),
  });
  expect(result.updated).toEqual({ approvedMs: 8_000, allocations: previous.allocations, unallocatedMs: 5_000 });
  expect(result.audit).toMatchObject({
    actorId: "supervisor", reason: "Corrected shift", workDate: "2026-11-05",
    previous, updated: result.updated,
  });
  expect(previous.unallocatedMs).toBe(1_000);
});

test("requires explicit allocation corrections when reducing approved time below allocated time", () => {
  const input = {
    workDate: "2026-11-05",
    previous: {
      approvedMs: 4_000,
      allocations: [{ workPackageId: "slab", durationMs: 3_000 }],
      unallocatedMs: 1_000,
    },
    actorId: "supervisor",
    reason: "Corrected shift",
    at: new Date("2026-11-05T18:00:00Z"),
  };
  expect(() => planDailyLaborChange({
    ...input, change: { kind: "approval", approvedMs: 2_500 },
  })).toThrow(/exceed approved time/);
  expect(planDailyLaborChange({
    ...input,
    change: {
      kind: "approval", approvedMs: 2_500,
      correctedAllocations: [{ workPackageId: "slab", durationMs: 2_000 }],
    },
  }).updated).toEqual({
    approvedMs: 2_500,
    allocations: [{ workPackageId: "slab", durationMs: 2_000 }],
    unallocatedMs: 500,
  });
});

test("allocates only previously approved time and rejects inconsistent balances", () => {
  const input = {
    workDate: "2026-11-05",
    previous: { approvedMs: 4_000, allocations: [], unallocatedMs: 4_000 },
    actorId: "supervisor",
    reason: "Allocate work",
    at: new Date("2026-11-05T18:00:00Z"),
  };
  expect(planDailyLaborChange({
    ...input, change: { kind: "allocation", allocations: [{ workPackageId: "slab", durationMs: 3_000 }] },
  }).updated.unallocatedMs).toBe(1_000);
  expect(() => planDailyLaborChange({
    ...input, change: { kind: "allocation", allocations: [{ workPackageId: "slab", durationMs: 4_001 }] },
  })).toThrow(/exceed approved time/);
  expect(() => planDailyLaborChange({
    ...input, previous: { ...input.previous, unallocatedMs: 0 },
    change: { kind: "allocation", allocations: [] },
  })).toThrow(/inconsistent/);
  expect(() => planDailyLaborChange({
    ...input, reason: " ", change: { kind: "allocation", allocations: [] },
  })).toThrow(/reason/);
});
