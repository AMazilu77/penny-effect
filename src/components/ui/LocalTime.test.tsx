// The server render (and the first render while the browser hydrates) must use
// the fixed fallback zone, so the HTML never depends on Vercel's UTC clock and
// hydration never mismatches. renderToString runs the server path of
// useSyncExternalStore (getServerSnapshot).
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LocalTime } from "./LocalTime";

const ELEVEN_PM_EASTERN_DEC_1 = new Date("2026-12-02T04:15:00.000Z");

describe("LocalTime (server render)", () => {
  it("renders a <time> with the UTC instant in dateTime and the America/New_York date as text", () => {
    const html = renderToString(<LocalTime value={ELEVEN_PM_EASTERN_DEC_1} className="text-sm" />);
    expect(html).toBe('<time dateTime="2026-12-02T04:15:00.000Z" class="text-sm">Dec 1, 2026</time>');
  });

  it("renders date and time with the zone name", () => {
    const html = renderToString(<LocalTime value="2026-12-02T04:15:00.000Z" style="dateTime" />);
    expect(html).toContain("Dec 1, 2026, 11:15 PM EST");
  });

  it("renders nothing for an invalid date", () => {
    expect(renderToString(<LocalTime value="nope" />)).toBe("");
  });
});
