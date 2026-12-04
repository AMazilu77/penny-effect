import { describe, expect, it } from "vitest";
import { isSessionEnded, SessionEndedError, sessionRoleFromDb, signInRefused } from "@/lib/session-guard";

describe("sessionRoleFromDb", () => {
  it("keeps the role from the database, so promotions and demotions show at once", () => {
    expect(sessionRoleFromDb({ role: "ADMIN", disabledAt: null })).toBe("ADMIN");
    expect(sessionRoleFromDb({ role: "USER", disabledAt: null })).toBe("USER");
    expect(sessionRoleFromDb({ role: "OWNER", disabledAt: null })).toBe("OWNER");
    expect(sessionRoleFromDb({ role: "weird", disabledAt: null })).toBe("USER");
  });

  it("ends the session of a disabled or deleted account", () => {
    expect(() => sessionRoleFromDb({ role: "OWNER", disabledAt: new Date() })).toThrow(SessionEndedError);
    expect(() => sessionRoleFromDb(null)).toThrow(SessionEndedError);
    expect(() => sessionRoleFromDb(undefined)).toThrow(SessionEndedError);
  });
});

describe("signInRefused", () => {
  it("refuses only an existing, disabled account", () => {
    expect(signInRefused({ disabledAt: new Date() })).toBe(true);
    expect(signInRefused({ disabledAt: null })).toBe(false);
    expect(signInRefused(null)).toBe(false);
  });
});

describe("isSessionEnded", () => {
  it("recognises the error, also as NextAuth's logger passes it on", () => {
    expect(isSessionEnded(new SessionEndedError())).toBe(true);
    expect(isSessionEnded({ name: "SessionEndedError", message: "x" })).toBe(true);
    expect(isSessionEnded({ error: { name: "SessionEndedError" } })).toBe(true);
    expect(isSessionEnded(new Error("JWT invalid"))).toBe(false);
    expect(isSessionEnded(null)).toBe(false);
  });

  it("says nothing about the user", () => {
    expect(new SessionEndedError().message).not.toMatch(/@|user_|id/i);
  });
});
