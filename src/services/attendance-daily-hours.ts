export interface AttendanceDailyPortion {
  workDate: string;
  durationMs: number;
  durationMinutes: number;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

function offsetAt(formatter: Intl.DateTimeFormat, instant: number): number {
  const name = formatter.formatToParts(instant).find((part) => part.type === "timeZoneName")?.value;
  if (name === "GMT") return 0;
  const match = /^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(name ?? "");
  if (!match) throw new RangeError("Unable to determine time zone offset");
  const seconds = Number(match[2]) * 3600 + Number(match[3]) * 60 + Number(match[4] ?? 0);
  return (match[1] === "-" ? -1 : 1) * seconds * 1000;
}

export async function splitAttendanceDailyHours(
  checkIn: Date,
  checkOut: Date,
  timeZone: string,
): Promise<AttendanceDailyPortion[]> {
  const start = checkIn instanceof Date ? checkIn.getTime() : NaN;
  const end = checkOut instanceof Date ? checkOut.getTime() : NaN;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      end <= start || !Number.isSafeInteger(end - start)) {
    throw new RangeError("Attendance interval must have valid, increasing timestamps");
  }
  if (typeof timeZone !== "string" || !timeZone || /^[+-]/.test(timeZone)) {
    throw new RangeError("Invalid IANA time zone");
  }
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" });
  } catch {
    throw new RangeError("Invalid IANA time zone");
  }

  const totals = new Map<string, number>();
  let cursor = start;
  let processedSegments = 0;
  while (cursor < end) {
    const offset = offsetAt(formatter, cursor);
    const sampleEnd = Math.min(end, cursor + HOUR_MS);
    let segmentEnd = sampleEnd;

    if (offsetAt(formatter, sampleEnd - 1) !== offset) {
      let low = cursor + 1;
      let high = sampleEnd - 1;
      while (low < high) {
        const middle = low + Math.floor((high - low) / 2);
        if (offsetAt(formatter, middle) === offset) low = middle + 1;
        else high = middle;
      }
      segmentEnd = low;
    }

    const localInstant = cursor + offset;
    const localDate = new Date(localInstant);
    const year = localDate.getUTCFullYear();
    if (year < 1 || year > 9999 || !Number.isFinite(year)) {
      throw new RangeError("Local work date is outside the supported range");
    }
    const workDate = localDate.toISOString().slice(0, 10);
    const nextMidnight = (Math.floor(localInstant / DAY_MS) + 1) * DAY_MS - offset;
    segmentEnd = Math.min(segmentEnd, nextMidnight);
    totals.set(workDate, (totals.get(workDate) ?? 0) + segmentEnd - cursor);
    cursor = segmentEnd;
    if (++processedSegments % 128 === 0 && cursor < end) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  const portions: AttendanceDailyPortion[] = [];
  for (const [workDate, durationMs] of totals) {
    portions.push({ workDate, durationMs, durationMinutes: durationMs / 60_000 });
    if (portions.length % 128 === 0 && portions.length < totals.size) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  return portions;
}
