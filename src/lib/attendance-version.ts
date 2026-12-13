export function nextAttendanceUpdatedAt(
  previous: Date,
  now: Date = new Date(),
): Date {
  return new Date(Math.max(now.getTime(), previous.getTime() + 1));
}
