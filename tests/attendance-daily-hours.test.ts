import { describe, expect, test } from "vitest";
import { splitAttendanceDailyHours } from "../src/services/attendance-daily-hours";

describe("splitAttendanceDailyHours", () => {
  test("allows other event-loop work while processing a long interval", async () => {
    let timerRan = false;
    const timer = setTimeout(() => { timerRan = true; }, 0);
    await splitAttendanceDailyHours(
      new Date("2026-01-01T00:00:00Z"),
      new Date("2026-02-01T00:00:00Z"),
      "UTC",
    );
    expect(timerRan).toBe(true);
    clearTimeout(timer);
  });

  test("splits at project-local midnight without changing punches or losing milliseconds", async () => {
    const checkIn = new Date("2026-03-04T03:00:00.250Z");
    const checkOut = new Date("2026-03-04T07:07:30.750Z");

    expect(await splitAttendanceDailyHours(checkIn, checkOut, "America/New_York")).toEqual([
      { workDate: "2026-03-03", durationMs: 7_199_750, durationMinutes: 7_199_750 / 60_000 },
      { workDate: "2026-03-04", durationMs: 7_650_750, durationMinutes: 7_650_750 / 60_000 },
    ]);
    expect(checkIn.toISOString()).toBe("2026-03-04T03:00:00.250Z");
    expect(checkOut.toISOString()).toBe("2026-03-04T07:07:30.750Z");
  });

  test.each([
    ["spring forward", "2026-03-08T04:00:00Z", "2026-03-08T08:00:00Z", 1, 3],
    ["fall back", "2026-11-01T03:00:00Z", "2026-11-01T09:00:00Z", 1, 5],
  ])("preserves elapsed time across %s", async (_, start, end, firstHours, secondHours) => {
    const result = await splitAttendanceDailyHours(new Date(start), new Date(end), "America/New_York");
    expect(result.map((portion) => portion.durationMs)).toEqual([
      firstHours * 3_600_000,
      secondHours * 3_600_000,
    ]);
    expect(result.map((portion) => portion.workDate)).toEqual(
      start.includes("03-08") ? ["2026-03-07", "2026-03-08"] : ["2026-10-31", "2026-11-01"],
    );
    expect(result.reduce((sum, portion) => sum + portion.durationMs, 0)).toBe(
      new Date(end).getTime() - new Date(start).getTime(),
    );
  });

  test("handles a skipped local date when the zone crosses the date line", async () => {
    expect(
      await splitAttendanceDailyHours(
        new Date("2011-12-30T09:30:00Z"),
        new Date("2011-12-30T10:30:00Z"),
        "Pacific/Apia",
      ),
    ).toEqual([
      { workDate: "2011-12-29", durationMs: 1_800_000, durationMinutes: 30 },
      { workDate: "2011-12-31", durationMs: 1_800_000, durationMinutes: 30 },
    ]);
  });

  test("combines a date repeated when a midnight clock change moves backward", async () => {
    expect(
      await splitAttendanceDailyHours(
        new Date("1988-10-30T01:29:00Z"),
        new Date("1988-10-30T03:31:00Z"),
        "America/St_Johns",
      ),
    ).toEqual([
      { workDate: "1988-10-29", durationMs: 7_200_000, durationMinutes: 120 },
      { workDate: "1988-10-30", durationMs: 120_000, durationMinutes: 2 },
    ]);
  });

  test("does not create an empty portion when checkout is at midnight", async () => {
    expect(
      await splitAttendanceDailyHours(
        new Date("2026-03-03T22:00:00Z"),
        new Date("2026-03-04T00:00:00Z"),
        "UTC",
      ),
    ).toEqual([{ workDate: "2026-03-03", durationMs: 7_200_000, durationMinutes: 120 }]);
  });

  test("rejects invalid, empty, inverted intervals and invalid time zones", async () => {
    const start = new Date("2026-03-03T22:00:00Z");
    const end = new Date("2026-03-04T00:00:00Z");
    await expect(splitAttendanceDailyHours(new Date(NaN), end, "UTC")).rejects.toThrow(RangeError);
    await expect(splitAttendanceDailyHours(start, new Date(NaN), "UTC")).rejects.toThrow(RangeError);
    await expect(splitAttendanceDailyHours(start, start, "UTC")).rejects.toThrow(RangeError);
    await expect(splitAttendanceDailyHours(end, start, "UTC")).rejects.toThrow(RangeError);
    await expect(splitAttendanceDailyHours(start, end, "Not/A_Timezone")).rejects.toThrow(RangeError);
    await expect(splitAttendanceDailyHours(start, end, "")).rejects.toThrow(RangeError);
  });
});
