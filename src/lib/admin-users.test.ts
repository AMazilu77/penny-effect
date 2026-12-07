import { describe, expect, it } from "vitest";
import {
  isDisposableEmail,
  localDayRange,
  localToday,
  parseUserListParams,
  safeUsersPath,
  signupDays,
  userListHref,
  userListOrderBy,
  userListWhere,
  withParam,
} from "@/lib/admin-users";

describe("parseUserListParams / userListHref", () => {
  it("defaults to newest first, page 1", () => {
    expect(parseUserListParams({})).toEqual({ q: "", role: null, flag: null, day: null, sort: "joined", dir: "desc", page: 1 });
  });

  it("ignores anything unknown or out of range", () => {
    const p = parseUserListParams({ sort: "passwordHash", dir: "sideways", role: "ROOT", flag: "evil", day: "2026-13-45", page: "-3" });
    expect(p).toMatchObject({ sort: "joined", dir: "desc", role: null, flag: null, day: null, page: 1 });
  });

  it("text sorts default to A→Z", () => {
    expect(parseUserListParams({ sort: "email" }).dir).toBe("asc");
  });

  it("round-trips through the URL, back to page 1 on a change", () => {
    const p = parseUserListParams({ q: "bot", role: "USER", flag: "disposable", sort: "donations", dir: "asc", page: "3" });
    expect(userListHref(p, { page: 3 })).toBe("/admin/users?q=bot&role=USER&flag=disposable&sort=donations&dir=asc&page=3");
    expect(userListHref(p, { role: null })).toBe("/admin/users?q=bot&flag=disposable&sort=donations&dir=asc");
    expect(userListHref(parseUserListParams({}))).toBe("/admin/users");
  });
});

describe("userListWhere / userListOrderBy", () => {
  it("searches name and email, case-insensitively", () => {
    expect(userListWhere(parseUserListParams({ q: "Ada" }))).toEqual({
      AND: [{ OR: [{ email: { contains: "Ada", mode: "insensitive" } }, { name: { contains: "Ada", mode: "insensitive" } }] }],
    });
  });

  it("filters suspicious accounts", () => {
    expect(userListWhere(parseUserListParams({ flag: "no-onboarding" }))).toEqual({ AND: [{ hasCompletedOnboarding: false }] });
    expect(userListWhere(parseUserListParams({ flag: "disabled" }))).toEqual({ AND: [{ disabledAt: { not: null } }] });
    const disposable = userListWhere(parseUserListParams({ flag: "disposable" }));
    expect(JSON.stringify(disposable)).toContain("@mailinator.com");
  });

  it("filters one New York day", () => {
    expect(userListWhere(parseUserListParams({ day: "2026-12-01" }))).toEqual({
      AND: [{ createdAt: { gte: new Date("2026-12-01T05:00:00.000Z"), lt: new Date("2026-12-02T05:00:00.000Z") } }],
    });
  });

  it("sorts with a stable tie-break, and counts and empty values sensibly", () => {
    expect(userListOrderBy("donations", "desc")).toEqual([{ donations: { _count: "desc" } }, { id: "asc" }]);
    expect(userListOrderBy("lastSignIn", "desc")).toEqual([{ lastSignInAt: { sort: "desc", nulls: "last" } }, { id: "asc" }]);
  });
});

describe("days in New York time", () => {
  it("handles standard time, daylight time and the switch days", () => {
    expect(localDayRange("2026-07-04")).toEqual({ gte: new Date("2026-07-04T04:00:00Z"), lt: new Date("2026-07-05T04:00:00Z") });
    // 2026-11-01: clocks go back, so the day is 25 hours long.
    expect(localDayRange("2026-11-01")).toEqual({ gte: new Date("2026-11-01T04:00:00Z"), lt: new Date("2026-11-02T05:00:00Z") });
    // 2026-03-08: clocks go forward, 23 hours.
    expect(localDayRange("2026-03-08")).toEqual({ gte: new Date("2026-03-08T05:00:00Z"), lt: new Date("2026-03-09T04:00:00Z") });
  });

  it("knows today's date there", () => {
    expect(localToday(new Date("2026-12-04T03:00:00Z"))).toBe("2026-12-03");
    expect(localToday(new Date("2026-12-04T06:00:00Z"))).toBe("2026-12-04");
  });
});

describe("signupDays", () => {
  it("fills empty days with zero, oldest first", () => {
    const days = signupDays([{ day: "2026-12-02", count: 2 }], "2026-12-03", 3);
    expect(days.map((d) => [d.day, d.count])).toEqual([
      ["2026-12-01", 0],
      ["2026-12-02", 2],
      ["2026-12-03", 0],
    ]);
  });

  it("crosses month and year ends", () => {
    expect(signupDays([], "2027-01-01", 2).map((d) => d.day)).toEqual(["2026-12-31", "2027-01-01"]);
  });

  it("marks a day well above a typical day as a burst", () => {
    const rows = [
      ...Array.from({ length: 29 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, "0")}`, count: 2 })),
      { day: "2026-11-30", count: 40 },
    ];
    const days = signupDays(rows, "2026-11-30", 30);
    expect(days.filter((d) => d.burst).map((d) => d.day)).toEqual(["2026-11-30"]);
  });

  it("a few signups on a quiet site aren't a burst", () => {
    const days = signupDays([{ day: "2026-11-30", count: 4 }], "2026-11-30", 30);
    expect(days.some((d) => d.burst)).toBe(false);
    expect(signupDays([{ day: "2026-11-30", count: 5 }], "2026-11-30", 30).at(-1)?.burst).toBe(true);
  });
});

describe("isDisposableEmail", () => {
  it("matches known throwaway domains and their subdomains only", () => {
    expect(isDisposableEmail("x@mailinator.com")).toBe(true);
    expect(isDisposableEmail("x@MAILINATOR.COM")).toBe(true);
    expect(isDisposableEmail("x@eu.mailinator.com")).toBe(true);
    expect(isDisposableEmail("x@gmail.com")).toBe(false);
    expect(isDisposableEmail("x@notmailinator.com")).toBe(false);
    expect(isDisposableEmail("mailinator.com")).toBe(false);
    expect(isDisposableEmail(null)).toBe(false);
  });
});

describe("safeUsersPath / withParam", () => {
  it("returns only to /admin/users pages", () => {
    expect(safeUsersPath("/admin/users?q=bo&sort=email")).toBe("/admin/users?q=bo&sort=email");
    expect(safeUsersPath("/admin/users/cmabc123")).toBe("/admin/users/cmabc123");
    for (const bad of ["https://evil.example", "//evil.example", "/admin/users/../../x", "/admin/usersx", "/admin/users\\@evil", 42, undefined]) {
      expect(safeUsersPath(bad)).toBe("/admin/users");
    }
  });

  it("adds a parameter after any query", () => {
    expect(withParam("/admin/users", "notice", "user-disabled")).toBe("/admin/users?notice=user-disabled");
    expect(withParam("/admin/users?q=a", "error", "user-self")).toBe("/admin/users?q=a&error=user-self");
  });
});
