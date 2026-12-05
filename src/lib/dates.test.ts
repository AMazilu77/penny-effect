import { describe, expect, it } from "vitest";
import { DEFAULT_TIME_ZONE, formatDate, isValidTimeZone } from "./dates";

// 11:15 PM Eastern (EST, UTC-5) on Dec 1, 2026 is 04:15 UTC on Dec 2.
const ELEVEN_PM_EASTERN_DEC_1 = new Date("2026-12-02T04:15:00.000Z");

describe("formatDate", () => {
  it("shows a gift or news item from 11:15 PM Eastern on Dec 1 as Dec 1 for an Eastern viewer", () => {
    expect(formatDate(ELEVEN_PM_EASTERN_DEC_1, "date", "America/New_York")).toBe("Dec 1, 2026");
  });

  it("uses America/New_York when no zone is given (server render, emails)", () => {
    expect(DEFAULT_TIME_ZONE).toBe("America/New_York");
    expect(formatDate(ELEVEN_PM_EASTERN_DEC_1)).toBe("Dec 1, 2026");
  });

  it("follows the viewer's zone: the same moment is already Dec 2 in UTC and in Berlin, still Dec 1 in Los Angeles", () => {
    expect(formatDate(ELEVEN_PM_EASTERN_DEC_1, "date", "UTC")).toBe("Dec 2, 2026");
    expect(formatDate(ELEVEN_PM_EASTERN_DEC_1, "date", "Europe/Berlin")).toBe("Dec 2, 2026");
    expect(formatDate(ELEVEN_PM_EASTERN_DEC_1, "date", "America/Los_Angeles")).toBe("Dec 1, 2026");
  });

  it("shows the time with the zone's short name", () => {
    expect(formatDate(ELEVEN_PM_EASTERN_DEC_1, "dateTime", "America/New_York")).toBe("Dec 1, 2026, 11:15 PM EST");
    expect(formatDate(ELEVEN_PM_EASTERN_DEC_1, "dateTime", "UTC")).toBe("Dec 2, 2026, 4:15 AM UTC");
  });

  it("handles daylight saving time (EDT in summer)", () => {
    expect(formatDate(new Date("2026-07-05T03:30:00.000Z"), "dateTime", "America/New_York")).toBe("Jul 4, 2026, 11:30 PM EDT");
  });

  it("shows month and year in the viewer's zone (11 PM Eastern on Nov 30 is still November)", () => {
    const nov30 = new Date("2026-12-01T04:00:00.000Z");
    expect(formatDate(nov30, "monthYear", "America/New_York")).toBe("Nov 2026");
    expect(formatDate(nov30, "monthYear", "UTC")).toBe("Dec 2026");
  });

  it("accepts ISO strings", () => {
    expect(formatDate("2026-12-02T04:15:00.000Z")).toBe("Dec 1, 2026");
  });

  it("falls back to the default zone for an unknown zone instead of throwing", () => {
    expect(isValidTimeZone("Mars/Olympus_Mons")).toBe(false);
    expect(formatDate(ELEVEN_PM_EASTERN_DEC_1, "date", "Mars/Olympus_Mons")).toBe("Dec 1, 2026");
  });

  it("returns an empty string for an invalid date", () => {
    expect(formatDate(new Date("not a date"))).toBe("");
  });
});
