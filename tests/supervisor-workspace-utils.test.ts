import { describe, expect, it } from "vitest";
import {
  getSuggestedAttendanceHoursMs,
  getGpsDisplayStatus,
  parsePackageAllocationInputs,
  parseProductionQuantityInput,
  prepareAttendanceApprovalChange,
  recordsForQuery,
  recordsForSelectedDate,
  summarizeDailyHours,
} from "../src/lib/supervisor-workspace-utils";

describe("supervisor workspace utilities", () => {
  it("uses amber review status when both GPS flags apply", () => {
    expect(
      getGpsDisplayStatus({ lowAccuracy: true, outsidePerimeter: true }),
    ).toBe("review");
  });

  it("reconciles daily hours exactly in milliseconds", () => {
    expect(
      summarizeDailyHours([
        {
          approvedHours: 3_600_000,
          allocatedPackageHours: [{ durationMs: 1_800_000 }],
          unallocatedHours: 1_800_000,
        },
        {
          approvedHours: 0,
          allocatedPackageHours: [],
          unallocatedHours: 0,
        },
      ]),
    ).toEqual({
      approvedMs: 3_600_000,
      allocatedMs: 1_800_000,
      unallocatedMs: 1_800_000,
      reconciled: true,
    });
  });

  it.each([5, 10])(
    "suggests %s punch-recorded hours without approving them",
    (hours) => {
      const recordedHoursMs = hours * 3_600_000;

      expect(
        getSuggestedAttendanceHoursMs({
          reviewStatus: "pending",
          approvedHoursMs: 0,
          recordedHoursMs,
        }),
      ).toBe(recordedHoursMs);
    },
  );

  it("preserves approved hours when punch duration is only a suggestion", () => {
    expect(
      getSuggestedAttendanceHoursMs({
        reviewStatus: "approved",
        approvedHoursMs: 4 * 3_600_000,
        recordedHoursMs: 10 * 3_600_000,
      }),
    ).toBe(4 * 3_600_000);
  });

  it("does not suggest hours when a record has no punch-derived duration", () => {
    expect(
      getSuggestedAttendanceHoursMs({
        reviewStatus: "pending",
        approvedHoursMs: 0,
        recordedHoursMs: null,
      }),
    ).toBe(0);
  });

  it("does not coerce a blank production quantity to zero", () => {
    expect(parseProductionQuantityInput("")).toBeNull();
    expect(parseProductionQuantityInput("  ")).toBeNull();
    expect(parseProductionQuantityInput("0")).toBe(0);
  });

  it("filters attendance and reports to the selected work date", () => {
    expect(
      recordsForSelectedDate(
        [
          { id: "previous-day", workDate: "2026-03-08" },
          { id: "selected-day", workDate: "2026-03-09" },
        ],
        "2026-03-09",
      ),
    ).toEqual([{ id: "selected-day", workDate: "2026-03-09" }]);
    expect(
      recordsForSelectedDate(
        [{ id: "previous-day", workDate: "2026-03-08" }],
        "2026-03-09",
      ),
    ).toEqual([]);
  });

  it("only exposes records for a successfully loaded current query", () => {
    const records = [{ id: "record-1", workDate: "2026-03-09" }];

    expect(
      recordsForQuery(records, null, "project-1:2026-03-09", "2026-03-09"),
    ).toEqual([]);
    expect(
      recordsForQuery(
        records,
        "project-1:2026-03-08",
        "project-1:2026-03-09",
        "2026-03-09",
      ),
    ).toEqual([]);
    expect(
      recordsForQuery(
        records,
        "project-1:2026-03-09",
        "project-1:2026-03-09",
        "2026-03-09",
      ),
    ).toEqual(records);
  });

  it("parses package corrections only when they fit reduced approved hours", () => {
    expect(
      parsePackageAllocationInputs(
        { "package-1": "1", "package-2": "0.5" },
        ["package-1", "package-2"],
        2 * 3_600_000,
      ),
    ).toEqual([
      { workPackageId: "package-1", durationMs: 3_600_000 },
      { workPackageId: "package-2", durationMs: 1_800_000 },
    ]);
    expect(
      parsePackageAllocationInputs(
        { "package-1": "1.5", "package-2": "1" },
        ["package-1", "package-2"],
        2 * 3_600_000,
      ),
    ).toBeNull();
  });

  it("bundles corrected allocations with a reduced approval", () => {
    expect(
      prepareAttendanceApprovalChange({
        approvedHours: "2",
        reason: "  Corrected allocation  ",
        currentAllocations: [
          { workPackageId: "package-1", durationMs: 5_400_000 },
          { workPackageId: "package-2", durationMs: 5_400_000 },
        ],
        allocationHours: { "package-1": "1.25", "package-2": "0.75" },
        workPackageIds: ["package-1", "package-2"],
      }),
    ).toEqual({
      ok: true,
      approvedHoursMs: 2 * 3_600_000,
      allocations: [
        { workPackageId: "package-1", durationMs: 4_500_000 },
        { workPackageId: "package-2", durationMs: 2_700_000 },
      ],
      reason: "Corrected allocation",
    });
  });
});
