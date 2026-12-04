// The user list at /admin/users (D-030): search, filters, sorting, paging,
// and signups per day for spotting bot bursts. Pure, so it's unit-tested;
// the page runs the queries. Never selects password hashes or tokens.
import type { Prisma } from "@/generated/prisma/client";
import { DEFAULT_TIME_ZONE } from "@/lib/dates";
import { ROLES, type Role } from "@/lib/permissions";

export const USER_SORTS = ["joined", "name", "email", "role", "lastSignIn", "causes", "donations"] as const;
export type UserSort = (typeof USER_SORTS)[number];

export const USER_SORT_LABELS: Record<UserSort, string> = {
  joined: "Joined",
  name: "Name",
  email: "Email",
  role: "Role",
  lastSignIn: "Last sign-in",
  causes: "Causes",
  donations: "Donations",
};

/** Filters for looking into suspicious accounts. */
export const USER_FLAGS = ["no-onboarding", "disposable", "disabled", "never-signed-in"] as const;
export type UserFlag = (typeof USER_FLAGS)[number];

export const USER_FLAG_LABELS: Record<UserFlag, string> = {
  "no-onboarding": "Never finished onboarding",
  disposable: "Disposable-looking email",
  disabled: "Disabled",
  "never-signed-in": "No sign-in recorded",
};

export const USERS_PER_PAGE = 50;

export type UserListParams = {
  q: string;
  role: Role | null;
  flag: UserFlag | null;
  /** A day (YYYY-MM-DD, in DEFAULT_TIME_ZONE): only users who joined that day. */
  day: string | null;
  sort: UserSort;
  dir: "asc" | "desc";
  page: number;
};

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Reads the list's query string. Anything unknown falls back to the default. */
export function parseUserListParams(search: Search): UserListParams {
  const sort = one(search.sort);
  const dir = one(search.dir);
  const role = one(search.role);
  const flag = one(search.flag);
  const day = one(search.day);
  const page = Number.parseInt(one(search.page) ?? "1", 10);
  const parsedSort: UserSort = (USER_SORTS as readonly string[]).includes(sort ?? "") ? (sort as UserSort) : "joined";
  return {
    q: (one(search.q) ?? "").trim().slice(0, 100),
    role: (ROLES as readonly string[]).includes(role ?? "") ? (role as Role) : null,
    flag: (USER_FLAGS as readonly string[]).includes(flag ?? "") ? (flag as UserFlag) : null,
    day: day && DAY.test(day) && !Number.isNaN(Date.parse(`${day}T12:00:00Z`)) ? day : null,
    sort: parsedSort,
    // Default: newest first for dates and counts, A→Z for text.
    dir: dir === "asc" || dir === "desc" ? dir : defaultDir(parsedSort),
    page: Number.isFinite(page) && page >= 1 && page <= 10_000 ? page : 1,
  };
}

export function defaultDir(sort: UserSort): "asc" | "desc" {
  return sort === "name" || sort === "email" ? "asc" : "desc";
}

/** The list URL for these params, with `changes` applied (and back to page 1 unless a page is given). */
export function userListHref(params: UserListParams, changes: Partial<UserListParams> = {}): string {
  const p = { ...params, page: 1, ...changes };
  const qs = new URLSearchParams();
  if (p.q) qs.set("q", p.q);
  if (p.role) qs.set("role", p.role);
  if (p.flag) qs.set("flag", p.flag);
  if (p.day) qs.set("day", p.day);
  if (p.sort !== "joined") qs.set("sort", p.sort);
  if (p.dir !== defaultDir(p.sort)) qs.set("dir", p.dir);
  if (p.page > 1) qs.set("page", String(p.page));
  const s = qs.toString();
  return s ? `/admin/users?${s}` : "/admin/users";
}

// ---- Disposable email domains ----
// Well-known throwaway-inbox services. A match is a hint to look closer,
// never proof: real people use some of these too.
export const DISPOSABLE_DOMAINS = [
  "10minutemail.com",
  "dispostable.com",
  "emailondeck.com",
  "fakeinbox.com",
  "getairmail.com",
  "getnada.com",
  "guerrillamail.com",
  "guerrillamail.net",
  "guerrillamailblock.com",
  "maildrop.cc",
  "mailinator.com",
  "mailnesia.com",
  "mintemail.com",
  "mohmal.com",
  "moakt.com",
  "sharklasers.com",
  "spam4.me",
  "temp-mail.org",
  "tempail.com",
  "tempmail.com",
  "tempmail.dev",
  "tempmailo.com",
  "tempr.email",
  "throwawaymail.com",
  "trashmail.com",
  "yopmail.com",
] as const;

/** True when the email's domain (or a subdomain of it) is a known throwaway service. */
export function isDisposableEmail(email: string | null | undefined): boolean {
  const domain = email?.split("@").pop()?.trim().toLowerCase();
  if (!domain || !email?.includes("@")) return false;
  return DISPOSABLE_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`));
}

// ---- Days in the site's time zone ----

/** The offset of `timeZone` from UTC at `instant`, in minutes (New York: -300 or -240). */
function offsetMinutes(instant: Date, timeZone: string): number {
  const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(instant)
    .find((p) => p.type === "timeZoneName")?.value;
  const m = part?.match(/GMT([+-])(\d{2}):?(\d{2})?/);
  if (!m) return 0;
  const minutes = Number(m[2]) * 60 + Number(m[3] ?? 0);
  return m[1] === "-" ? -minutes : minutes;
}

/** The instant a local day starts. DST changes happen at 2am, never at midnight. */
function startOfLocalDay(day: string, timeZone: string): Date {
  const [y, mo, d] = day.split("-").map(Number);
  const utcMidnight = Date.UTC(y, mo - 1, d);
  return new Date(utcMidnight - offsetMinutes(new Date(utcMidnight), timeZone) * 60_000);
}

/** The local day after `day` (YYYY-MM-DD). */
export function nextDay(day: string): string {
  const [y, mo, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d + 1)).toISOString().slice(0, 10);
}

/** [start, end) of a local day, as instants for a createdAt filter. */
export function localDayRange(day: string, timeZone: string = DEFAULT_TIME_ZONE): { gte: Date; lt: Date } {
  return { gte: startOfLocalDay(day, timeZone), lt: startOfLocalDay(nextDay(day), timeZone) };
}

/** Today's date (YYYY-MM-DD) in the time zone. */
export function localToday(now: Date, timeZone: string = DEFAULT_TIME_ZONE): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

// ---- Query building ----

export function userListWhere(params: UserListParams): Prisma.UserWhereInput {
  const and: Prisma.UserWhereInput[] = [];
  if (params.q) {
    and.push({
      OR: [
        { email: { contains: params.q, mode: "insensitive" } },
        { name: { contains: params.q, mode: "insensitive" } },
      ],
    });
  }
  if (params.role) and.push({ role: params.role });
  if (params.day) and.push({ createdAt: localDayRange(params.day) });
  switch (params.flag) {
    case "no-onboarding":
      and.push({ hasCompletedOnboarding: false });
      break;
    case "disposable":
      and.push({ OR: DISPOSABLE_DOMAINS.flatMap((d) => [{ email: { endsWith: `@${d}`, mode: "insensitive" as const } }, { email: { endsWith: `.${d}`, mode: "insensitive" as const } }]) });
      break;
    case "disabled":
      and.push({ disabledAt: { not: null } });
      break;
    case "never-signed-in":
      and.push({ lastSignInAt: null });
      break;
  }
  return and.length > 0 ? { AND: and } : {};
}

export function userListOrderBy(sort: UserSort, dir: "asc" | "desc"): Prisma.UserOrderByWithRelationInput[] {
  const nullsLast = { sort: dir, nulls: "last" } as const;
  const primary: Prisma.UserOrderByWithRelationInput = {
    joined: { createdAt: dir },
    name: { name: nullsLast },
    email: { email: nullsLast },
    role: { role: dir },
    lastSignIn: { lastSignInAt: nullsLast },
    causes: { interests: { _count: dir } },
    donations: { donations: { _count: dir } },
  }[sort];
  // A stable order between pages for rows that tie.
  return [primary, { id: "asc" }];
}

// ---- Signups per day ----

export type SignupDay = { day: string; count: number; burst: boolean };

/** A day is a burst when it has at least this many signups… */
export const BURST_MIN = 5;
/** …and at least this many times the window's typical (median) day. */
export const BURST_FACTOR = 3;

/**
 * One entry per day for the `days` days ending `endDay` (oldest first),
 * zero for days without signups, each marked when it looks like a burst.
 */
export function signupDays(rows: { day: string; count: number }[], endDay: string, days: number): SignupDay[] {
  const byDay = new Map(rows.map((r) => [r.day, r.count]));
  const list: string[] = [];
  let d = endDay;
  for (let i = 0; i < days; i++) {
    list.unshift(d);
    const [y, mo, dd] = d.split("-").map(Number);
    d = new Date(Date.UTC(y, mo - 1, dd - 1)).toISOString().slice(0, 10);
  }
  const counts = list.map((day) => byDay.get(day) ?? 0);
  const sorted = [...counts].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : 0;
  const threshold = Math.max(BURST_MIN, BURST_FACTOR * Math.max(median, 1));
  return list.map((day, i) => ({ day, count: counts[i], burst: counts[i] >= threshold }));
}

// ---- Where an action returns to ----

const USERS_PATH = /^\/admin\/users(\/[A-Za-z0-9_-]{1,64})?(\?[A-Za-z0-9=&%._~+-]{0,500})?$/;

/**
 * The page an action on /admin/users returns to: the list (with its search
 * and sort) or one user's page. Anything else, e.g. another site, gives the
 * plain list, so the field can't be used to send an admin elsewhere.
 */
export function safeUsersPath(value: unknown): string {
  return typeof value === "string" && USERS_PATH.test(value) ? value : "/admin/users";
}

/** `path` with ?key=value added (after any query it already has). */
export function withParam(path: string, key: string, value: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(value)}`;
}
