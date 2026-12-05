// How dates and times are shown to people. Timestamps are stored in UTC (Postgres
// `timestamp` + JavaScript `Date`); only the *display* depends on a time zone.
//
// In the browser we use the viewer's own time zone (see `LocalTime`). Where there
// is no browser (the server's first render, and later emails or social images),
// we use DEFAULT_TIME_ZONE. Vercel's servers run in UTC, so formatting on the
// server without a zone showed a news item posted at 11:15 PM Eastern on Dec 1
// as "Dec 2".

/** The time zone used when the viewer's is unknown. Most users are in the US Eastern zone for now. */
export const DEFAULT_TIME_ZONE = "America/New_York";

export type DateStyle = "date" | "dateTime" | "monthYear";

const OPTIONS: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  // "Dec 1, 2026"
  date: { month: "short", day: "numeric", year: "numeric" },
  // "Dec 1, 2026, 11:15 PM EST" (the zone name says which clock the time is on)
  dateTime: { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" },
  // "Dec 2026"
  monthYear: { month: "short", year: "numeric" },
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(style: DateStyle, timeZone: string): Intl.DateTimeFormat {
  const key = `${style}|${timeZone}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { ...OPTIONS[style], timeZone });
    formatters.set(key, f);
  }
  return f;
}

/** True if this JavaScript runtime knows the IANA time zone name. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Formats a moment for display in `timeZone` (default: DEFAULT_TIME_ZONE).
 * An unknown zone falls back to the default instead of throwing, so a strange
 * browser setting can never break a page.
 */
export function formatDate(value: Date | string, style: DateStyle = "date", timeZone: string = DEFAULT_TIME_ZONE): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  const zone = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE;
  return formatter(style, zone).format(date);
}

/** The browser's time zone, or the default when it can't be read. Call only in the browser. */
export function browserTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone && isValidTimeZone(zone) ? zone : DEFAULT_TIME_ZONE;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}
