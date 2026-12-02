import { describe, expect, it } from "vitest";
import { EVERYORG_CACHE_MAX_SECONDS, parseCacheSeconds } from "./config";

describe("EVERYORG_CACHE_SECONDS", () => {
  it("defaults to 1 hour", () => {
    expect(EVERYORG_CACHE_MAX_SECONDS).toBe(3600);
    expect(parseCacheSeconds(undefined)).toBe(3600);
    expect(parseCacheSeconds("")).toBe(3600);
  });

  it("can be lowered, or set to 0 for no caching", () => {
    expect(parseCacheSeconds("300")).toBe(300);
    expect(parseCacheSeconds("0")).toBe(0);
  });

  it("never goes above 1 hour", () => {
    expect(parseCacheSeconds("86400")).toBe(3600);
  });

  it("ignores values that aren't whole non-negative seconds", () => {
    for (const raw of ["-5", "1.5", "an hour", "NaN"]) expect(parseCacheSeconds(raw)).toBe(3600);
  });
});
