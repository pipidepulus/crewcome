import { describe, expect, it } from "vitest";
import { needsQuoteFollowUp } from "../src/services/quote-follow-up";

describe("quote follow-up", () => {
  const quotedAt = new Date("2026-01-01T00:00:00Z");

  it("becomes due twelve hours after an unconfirmed quote", () => {
    expect(needsQuoteFollowUp(quotedAt, new Date("2026-01-01T11:59:59.999Z"), null)).toBe(false);
    expect(needsQuoteFollowUp(quotedAt, new Date("2026-01-01T12:00:00Z"), null)).toBe(true);
  });

  it("does not request follow-up after an external purchase confirmation", () => {
    expect(needsQuoteFollowUp(
      quotedAt, new Date("2026-01-02T00:00:00Z"), new Date("2026-01-01T13:00:00Z"),
    )).toBe(false);
  });

  it("rejects invalid or impossible timestamps", () => {
    expect(() => needsQuoteFollowUp(new Date("invalid"), quotedAt, null)).toThrow();
    expect(() => needsQuoteFollowUp(quotedAt, quotedAt, new Date("2026-01-01T01:00:00Z"))).toThrow();
  });
});
