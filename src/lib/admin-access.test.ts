import { describe, expect, it } from "vitest";
import { decideAccess } from "@/lib/admin-access";

const row = (role: string, disabledAt: Date | null = null) => ({ role, disabledAt });

describe("decideAccess", () => {
  it("lets in ADMINs and OWNERs, by the role in the database", () => {
    expect(decideAccess("u1", row("ADMIN"), "admin.access")).toEqual({ ok: true, actor: { id: "u1", role: "ADMIN", disabled: false } });
    expect(decideAccess("u1", row("OWNER"), "audit.view")).toEqual({ ok: true, actor: { id: "u1", role: "OWNER", disabled: false } });
  });

  it("turns away signed-out visitors", () => {
    expect(decideAccess(undefined, row("ADMIN"), "admin.access")).toEqual({ ok: false, reason: "signed-out" });
    expect(decideAccess("", undefined, "admin.access")).toEqual({ ok: false, reason: "signed-out" });
  });

  it("turns away regular users, deleted users and unknown roles (404)", () => {
    expect(decideAccess("u1", row("USER"), "admin.access")).toEqual({ ok: false, reason: "not-admin" });
    expect(decideAccess("u1", undefined, "admin.access")).toEqual({ ok: false, reason: "not-admin" });
    expect(decideAccess("u1", null, "admin.access")).toEqual({ ok: false, reason: "not-admin" });
    expect(decideAccess("u1", row("admin"), "admin.access")).toEqual({ ok: false, reason: "not-admin" });
  });

  it("turns away a disabled admin or owner", () => {
    expect(decideAccess("u1", row("OWNER", new Date()), "admin.access")).toEqual({ ok: false, reason: "not-admin" });
  });

  it("an ADMIN on an OWNER-only action is forbidden", () => {
    for (const action of ["audit.view", "settings.edit", "user.changeRole", "org.delete", "news.delete"] as const) {
      expect(decideAccess("u1", row("ADMIN"), action)).toEqual({ ok: false, reason: "forbidden" });
    }
  });

  it("follows a demotion at once: the same session, a new database role", () => {
    // The sign-in token may still say ADMIN; only the database row counts.
    expect(decideAccess("u1", row("ADMIN"), "org.verify").ok).toBe(true);
    expect(decideAccess("u1", row("USER"), "org.verify")).toEqual({ ok: false, reason: "not-admin" });
    expect(decideAccess("u1", row("OWNER"), "user.changeRole").ok).toBe(true);
    expect(decideAccess("u1", row("ADMIN"), "user.changeRole")).toEqual({ ok: false, reason: "forbidden" });
  });
});
