import { describe, expect, it } from "vitest";
import { lorenzPoints } from "./lorenz";
import { parseColor } from "./lorenz-render";

describe("lorenzPoints", () => {
  it("returns the requested number of finite points on the attractor", () => {
    const pts = lorenzPoints({ count: 2000 });
    expect(pts.length).toBe(6000);
    for (const v of pts) expect(Number.isFinite(v)).toBe(true);
    // The classic attractor stays within roughly |x|,|y| < 30 and 0 < z < 55.
    for (let i = 0; i < pts.length; i += 3) {
      expect(Math.abs(pts[i])).toBeLessThan(30);
      expect(Math.abs(pts[i + 1])).toBeLessThan(30);
      expect(pts[i + 2]).toBeGreaterThan(0);
      expect(pts[i + 2]).toBeLessThan(55);
    }
  });
});

describe("parseColor", () => {
  it("reads hex and rgb() colors", () => {
    expect(parseColor("#1b6b3c")).toEqual([27, 107, 60]);
    expect(parseColor(" #fff ")).toEqual([255, 255, 255]);
    expect(parseColor("rgb(1, 2, 3)")).toEqual([1, 2, 3]);
  });

  it("falls back to the brand green for anything else", () => {
    expect(parseColor("")).toEqual([27, 107, 60]);
    expect(parseColor("oklch(0.5 0.1 150)")).toEqual([27, 107, 60]);
  });
});
