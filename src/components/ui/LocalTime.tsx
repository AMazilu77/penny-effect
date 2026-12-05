"use client";
// A date or time shown in the viewer's own time zone.
//
// Why a client component: Server Components run on Vercel, whose clock is UTC,
// so they can't know where the viewer is. The browser does.
//
// How hydration stays clean: `useSyncExternalStore` gives React two values.
// `getServerSnapshot` (DEFAULT_TIME_ZONE, America/New_York) is used on the
// server and again while the browser hydrates, so the first browser render
// matches the HTML exactly and React reports no mismatch. Right after
// hydration React reads `getSnapshot` (the browser's zone) and re-renders only
// if it differs. On client-side navigations there's no server HTML to match,
// so the browser's zone is used straight away.
import { useSyncExternalStore } from "react";
import { browserTimeZone, DEFAULT_TIME_ZONE, formatDate, type DateStyle } from "@/lib/dates";

// The time zone never changes while the page is open, so there's nothing to subscribe to.
const subscribe = () => () => {};
const getServerTimeZone = () => DEFAULT_TIME_ZONE;

export function LocalTime({ value, style = "date", className }: { value: Date | string; style?: DateStyle; className?: string }) {
  const timeZone = useSyncExternalStore(subscribe, browserTimeZone, getServerTimeZone);
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return null;
  return (
    <time dateTime={date.toISOString()} className={className}>
      {formatDate(date, style, timeZone)}
    </time>
  );
}
