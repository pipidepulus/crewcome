export type AttendanceShiftTimeStyle = "time" | "dateTime";

export function formatAttendanceShiftTime(
  capturedAt: string,
  shiftTimeZone: string | undefined,
  projectTimeZone: string,
  style: AttendanceShiftTimeStyle,
): string {
  const date = new Date(capturedAt);
  const timeZone = shiftTimeZone ?? projectTimeZone;

  if (style === "time") {
    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    }).format(date);
  }

  return date.toLocaleString("en-US", { timeZone });
}
