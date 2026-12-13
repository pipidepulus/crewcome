import { describe, expect, it } from "vitest";
import {
  calculateActualLaborCostUsd,
  calculatePlannedLaborCostUsd,
  buildProjectCostReport,
  getProjectCostDateRanges,
} from "../src/services/project-cost-report";

describe("project labor cost reporting", () => {
  it("calculates planned cost from target labor hours and project worker rates", () => {
    const result = calculatePlannedLaborCostUsd(
      [
        { primaryWorkerType: "general_laborer", targetLaborHours: 10 },
        {
          primaryWorkerType: "heavy_equipment_operator",
          targetLaborHours: 2.5,
        },
      ],
      {
        general_laborer: 22,
        heavy_equipment_operator: 40,
      },
    );

    expect(result).toEqual({ status: "available", totalCostUsd: 320 });
  });

  it("does not report a planned total when a package rate is missing", () => {
    const result = calculatePlannedLaborCostUsd(
      [{ primaryWorkerType: "general_laborer", targetLaborHours: 10 }],
      {},
    );

    expect(result).toEqual({ status: "unavailable", reason: "missing_rate" });
  });

  it("does not infer a planned cost when a legacy package has no worker type", () => {
    const result = calculatePlannedLaborCostUsd(
      [{ targetLaborHours: 10 }],
      { general_laborer: 24 },
    );

    expect(result).toEqual({
      status: "unavailable",
      reason: "missing_worker_type",
    });
  });

  it("sums approved shift costs from their captured rates, including unallocated hours", () => {
    const result = calculateActualLaborCostUsd([
      {
        approvedHoursMs: 9_000_000,
        shiftLaborAttributions: [
          {
            shiftId: "shift-1",
            approvedHoursMs: 3_600_000,
            workerType: "general_laborer",
            rateUsd: 20,
            rateEffectiveAt: new Date("2026-01-01T00:00:00.000Z"),
            shiftStartedAt: new Date("2026-01-02T08:00:00.000Z"),
          },
          {
            shiftId: "shift-2",
            approvedHoursMs: 5_400_000,
            workerType: "heavy_equipment_operator",
            rateUsd: 40,
            rateEffectiveAt: new Date("2026-01-01T00:00:00.000Z"),
            shiftStartedAt: new Date("2026-01-02T12:00:00.000Z"),
          },
        ],
      },
    ]);

    expect(result).toEqual({ status: "available", totalCostUsd: 80 });
  });

  it("marks legacy approved hours without shift attribution as unavailable", () => {
    const result = calculateActualLaborCostUsd([
      { approvedHoursMs: 3_600_000 },
    ]);

    expect(result).toEqual({
      status: "unavailable",
      reason: "missing_shift_attribution",
      uncostedApprovedHoursMs: 3_600_000,
    });
  });

  it("rejects a partial shift attribution instead of under-reporting actual cost", () => {
    const result = calculateActualLaborCostUsd([
      {
        approvedHoursMs: 7_200_000,
        shiftLaborAttributions: [
          {
            shiftId: "shift-1",
            approvedHoursMs: 3_600_000,
            workerType: "general_laborer",
            rateUsd: 20,
            rateEffectiveAt: new Date("2026-01-01T00:00:00.000Z"),
            shiftStartedAt: new Date("2026-01-02T08:00:00.000Z"),
          },
        ],
      },
    ]);

    expect(result).toEqual({
      status: "unavailable",
      reason: "incomplete_shift_attribution",
      uncostedApprovedHoursMs: 3_600_000,
    });
  });

  it("uses the project time zone for consecutive seven-day comparison windows", () => {
    const result = getProjectCostDateRanges(
      "America/Los_Angeles",
      new Date("2026-03-08T07:30:00.000Z"),
    );

    expect(result).toEqual({
      current: { startDate: "2026-03-01", endDate: "2026-03-07" },
      previous: { startDate: "2026-02-22", endDate: "2026-02-28" },
    });
  });

  it("builds a project report from packages and daily attendance", () => {
    const report = buildProjectCostReport({
      project: {
        id: "project_1",
        name: "Warehouse",
        code: "WH-01",
        status: "active",
        timeZone: "America/Los_Angeles",
        laborRatesUsd: { general_laborer: 20 },
      },
      workPackages: [
        { primaryWorkerType: "general_laborer", targetLaborHours: 10 },
      ],
      attendanceRecords: [
        {
          workDate: "2026-03-07",
          approvedHours: 3_600_000,
          shiftLaborAttributions: [
            {
              shiftId: "shift-current",
              approvedHoursMs: 3_600_000,
              workerType: "general_laborer",
              rateUsd: 20,
              rateEffectiveAt: new Date("2026-03-01T00:00:00.000Z"),
              shiftStartedAt: new Date("2026-03-07T08:00:00.000Z"),
            },
          ],
        },
        {
          workDate: "2026-02-28",
          approvedHours: 7_200_000,
          shiftLaborAttributions: [
            {
              shiftId: "shift-previous",
              approvedHoursMs: 7_200_000,
              workerType: "general_laborer",
              rateUsd: 20,
              rateEffectiveAt: new Date("2026-02-01T00:00:00.000Z"),
              shiftStartedAt: new Date("2026-02-28T08:00:00.000Z"),
            },
          ],
        },
      ],
      now: new Date("2026-03-08T07:30:00.000Z"),
    });

    expect(report.costs).toEqual({
      planned: { status: "available", totalCostUsd: 200 },
      actual: { status: "available", totalCostUsd: 60 },
      currentPeriod: { status: "available", totalCostUsd: 20 },
      previousPeriod: { status: "available", totalCostUsd: 40 },
      trend: { status: "available", deltaUsd: -20, changePercent: -50 },
    });
    expect(report.laborHours).toEqual({
      approved: 3,
      currentPeriod: 1,
      previousPeriod: 2,
      trend: { status: "available", deltaHours: -1 },
    });
  });
});
