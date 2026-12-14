import { describe, expect, it } from "vitest";
import { formatAttendanceShiftTime } from "../src/lib/attendance-time-format";

describe("attendance shift time formatting", () => {
  const capturedAt = "2026-01-15T12:00:00.000Z";

  it("uses the time zone captured on the shift instead of the project's current zone", () => {
    expect(
      formatAttendanceShiftTime(
        capturedAt,
        "America/Los_Angeles",
        "America/New_York",
        "time",
      ),
    ).toBe("4:00 AM");
    expect(
      formatAttendanceShiftTime(
        capturedAt,
        "America/Los_Angeles",
        "America/New_York",
        "dateTime",
      ),
    ).toContain("4:00:00 AM");
  });

  it("falls back to the project's time zone when older shifts lack a snapshot", () => {
    expect(
      formatAttendanceShiftTime(
        capturedAt,
        undefined,
        "America/New_York",
        "time",
      ),
    ).toBe("7:00 AM");
  });
});
