const FOLLOW_UP_MS = 12 * 60 * 60 * 1000;

export function needsQuoteFollowUp(quotedAt: Date, now: Date, confirmedAt: Date | null): boolean {
  const quotedTime = quotedAt instanceof Date ? quotedAt.getTime() : NaN;
  const nowTime = now instanceof Date ? now.getTime() : NaN;
  const confirmedTime = confirmedAt instanceof Date ? confirmedAt.getTime() : NaN;
  if (!Number.isFinite(quotedTime) || !Number.isFinite(nowTime) || quotedTime > nowTime) {
    throw new RangeError("Invalid quote or current timestamp");
  }
  if (confirmedAt !== null && (!Number.isFinite(confirmedTime) || confirmedTime > nowTime)) {
    throw new RangeError("Invalid purchase confirmation timestamp");
  }
  return confirmedAt === null && nowTime - quotedTime >= FOLLOW_UP_MS;
}
