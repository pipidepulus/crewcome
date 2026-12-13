import { describe, expect, it } from "vitest";
import { nextAttendanceUpdatedAt } from "../src/lib/attendance-version";

describe("attendance update version timestamps", () => {
  it("advances by one millisecond when the clock has not advanced", () => {
    const previous = new Date("2026-03-08T12:00:00.000Z");

    expect(nextAttendanceUpdatedAt(previous, previous)).toEqual(
      new Date(previous.getTime() + 1),
    );
  });

  it("uses the current time when it is later than the previous version", () => {
    const previous = new Date("2026-03-08T12:00:00.000Z");
    const now = new Date(previous.getTime() + 5);

    expect(nextAttendanceUpdatedAt(previous, now)).toEqual(now);
  });
});
