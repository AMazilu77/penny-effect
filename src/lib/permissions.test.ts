import { describe, expect, it } from "vitest";
import {
  ACTIONS,
  can,
  confirmationMatches,
  CONFIRM_PHRASES,
  deleteUserBlocker,
  disableBlocker,
  isPromotion,
  isStaffRole,
  parseRole,
  roleChangeBlocker,
  type Action,
  type Actor,
  type Role,
  type TargetUser,
} from "@/lib/permissions";

const actor = (role: Role, extra: Partial<Actor> = {}): Actor => ({ id: `${role.toLowerCase()}-1`, role, disabled: false, ...extra });
const target = (role: Role, extra: Partial<TargetUser> = {}): TargetUser => ({ id: "target-1", role, disabled: false, ...extra });

// The whole matrix, written out so a change to any rule shows up here.
const EXPECTED: Record<Action, Record<Role, boolean>> = {
  "admin.access": { USER: false, ADMIN: true, OWNER: true },
  "org.edit": { USER: false, ADMIN: true, OWNER: true },
  "org.verify": { USER: false, ADMIN: true, OWNER: true },
  "org.delete": { USER: false, ADMIN: false, OWNER: true },
  "news.post": { USER: false, ADMIN: true, OWNER: true },
  "news.edit": { USER: false, ADMIN: true, OWNER: true },
  "news.unpublish": { USER: false, ADMIN: true, OWNER: true },
  "news.delete": { USER: false, ADMIN: false, OWNER: true },
  "region.manage": { USER: false, ADMIN: true, OWNER: true },
  "user.view": { USER: false, ADMIN: true, OWNER: true },
  "user.changeRole": { USER: false, ADMIN: false, OWNER: true },
  "user.disable": { USER: false, ADMIN: false, OWNER: true },
  "user.delete": { USER: false, ADMIN: false, OWNER: true },
  "user.sendWelcome": { USER: false, ADMIN: false, OWNER: true },
  "audit.view": { USER: false, ADMIN: false, OWNER: true },
  "settings.edit": { USER: false, ADMIN: false, OWNER: true },
};

describe("can", () => {
  it("covers every action", () => {
    expect(Object.keys(EXPECTED).sort()).toEqual([...ACTIONS].sort());
  });

  for (const action of ACTIONS) {
    for (const role of ["USER", "ADMIN", "OWNER"] as const) {
      it(`${role} ${EXPECTED[action][role] ? "may" : "may not"} ${action}`, () => {
        expect(can(actor(role), action)).toBe(EXPECTED[action][role]);
      });
    }
  }

  it("ADMIN can't change roles, hard-delete anything, see the audit log or settings", () => {
    const admin = actor("ADMIN");
    for (const a of ["user.changeRole", "user.disable", "user.delete", "org.delete", "news.delete", "audit.view", "settings.edit"] as const) {
      expect(can(admin, a)).toBe(false);
    }
  });

  it("a disabled account may do nothing, whatever its role", () => {
    for (const action of ACTIONS) expect(can(actor("OWNER", { disabled: true }), action)).toBe(false);
  });

  it("no actor, or an unknown role, may do nothing", () => {
    expect(can(null, "admin.access")).toBe(false);
    expect(can(undefined, "admin.access")).toBe(false);
    expect(can({ id: "x", role: "SUPERUSER" as Role, disabled: false }, "admin.access")).toBe(false);
    expect(can({ id: "x", role: "admin" as Role, disabled: false }, "admin.access")).toBe(false);
  });
});

describe("parseRole / isStaffRole / isPromotion", () => {
  it("accepts only the three roles, exactly", () => {
    expect(parseRole("OWNER")).toBe("OWNER");
    expect(parseRole("owner")).toBeNull();
    expect(parseRole(undefined)).toBeNull();
    expect(isStaffRole("ADMIN")).toBe(true);
    expect(isStaffRole("OWNER")).toBe(true);
    expect(isStaffRole("USER")).toBe(false);
  });

  it("a promotion is gaining admin access or becoming an OWNER", () => {
    expect(isPromotion("USER", "ADMIN")).toBe(true);
    expect(isPromotion("USER", "OWNER")).toBe(true);
    expect(isPromotion("ADMIN", "OWNER")).toBe(true);
    expect(isPromotion("OWNER", "ADMIN")).toBe(false);
    expect(isPromotion("ADMIN", "USER")).toBe(false);
    expect(isPromotion("ADMIN", "ADMIN")).toBe(false);
  });
});

describe("roleChangeBlocker", () => {
  const ok = { actor: actor("OWNER"), target: target("USER"), newRole: "ADMIN" as Role, enabledOwners: 1, confirmedOwner: false };

  it("lets an OWNER make a user an admin", () => {
    expect(roleChangeBlocker(ok)).toBeNull();
  });

  it("only an OWNER changes roles; an ADMIN can't, not even to ADMIN", () => {
    expect(roleChangeBlocker({ ...ok, actor: actor("ADMIN") })).toBe("not-allowed");
    expect(roleChangeBlocker({ ...ok, actor: actor("USER") })).toBe("not-allowed");
    expect(roleChangeBlocker({ ...ok, actor: null })).toBe("not-allowed");
    expect(roleChangeBlocker({ ...ok, actor: actor("OWNER", { disabled: true }) })).toBe("not-allowed");
  });

  it("nobody but an OWNER can create another OWNER", () => {
    expect(roleChangeBlocker({ ...ok, actor: actor("ADMIN"), newRole: "OWNER", confirmedOwner: true })).toBe("not-allowed");
    expect(roleChangeBlocker({ ...ok, newRole: "OWNER", confirmedOwner: true })).toBeNull();
  });

  it("making an OWNER needs the confirmation box", () => {
    expect(roleChangeBlocker({ ...ok, newRole: "OWNER" })).toBe("owner-confirm");
  });

  it("an OWNER can't change their own role (no self-demotion)", () => {
    const me = actor("OWNER");
    expect(roleChangeBlocker({ ...ok, actor: me, target: { ...target("OWNER"), id: me.id }, newRole: "USER", enabledOwners: 3 })).toBe("self");
    expect(roleChangeBlocker({ ...ok, actor: me, target: { ...target("OWNER"), id: me.id }, newRole: "ADMIN", enabledOwners: 3 })).toBe("self");
  });

  it("keeps at least one enabled OWNER", () => {
    expect(roleChangeBlocker({ ...ok, target: target("OWNER"), newRole: "ADMIN", enabledOwners: 1 })).toBe("last-owner");
    expect(roleChangeBlocker({ ...ok, target: target("OWNER"), newRole: "ADMIN", enabledOwners: 2 })).toBeNull();
    // Demoting a disabled OWNER doesn't reduce the enabled ones.
    expect(roleChangeBlocker({ ...ok, target: target("OWNER", { disabled: true }), newRole: "USER", enabledOwners: 1 })).toBeNull();
  });

  it("refuses a missing account and a no-op", () => {
    expect(roleChangeBlocker({ ...ok, target: null })).toBe("not-found");
    expect(roleChangeBlocker({ ...ok, target: target("ADMIN"), newRole: "ADMIN" })).toBe("no-change");
  });
});

describe("disableBlocker", () => {
  const ok = { actor: actor("OWNER"), target: target("USER"), disable: true, enabledOwners: 1 };

  it("lets an OWNER disable and re-enable someone else", () => {
    expect(disableBlocker(ok)).toBeNull();
    expect(disableBlocker({ ...ok, target: target("USER", { disabled: true }), disable: false })).toBeNull();
  });

  it("an ADMIN can't disable anyone", () => {
    expect(disableBlocker({ ...ok, actor: actor("ADMIN") })).toBe("not-allowed");
  });

  it("an OWNER can't disable themselves", () => {
    const me = actor("OWNER");
    expect(disableBlocker({ ...ok, actor: me, target: { ...target("OWNER"), id: me.id }, enabledOwners: 2 })).toBe("self");
  });

  it("can't disable the last enabled OWNER", () => {
    expect(disableBlocker({ ...ok, target: target("OWNER"), enabledOwners: 1 })).toBe("last-owner");
    expect(disableBlocker({ ...ok, target: target("OWNER"), enabledOwners: 2 })).toBeNull();
  });

  it("refuses a no-op and a missing account", () => {
    expect(disableBlocker({ ...ok, target: target("USER", { disabled: true }) })).toBe("no-change");
    expect(disableBlocker({ ...ok, disable: false })).toBe("no-change");
    expect(disableBlocker({ ...ok, target: null })).toBe("not-found");
  });
});

describe("deleteUserBlocker", () => {
  const ok = { actor: actor("OWNER"), target: target("USER"), enabledOwners: 1, confirmation: "delete this user" };

  it("lets an OWNER delete someone else with the typed confirmation", () => {
    expect(deleteUserBlocker(ok)).toBeNull();
    expect(deleteUserBlocker({ ...ok, confirmation: "  Delete   THIS user " })).toBeNull();
  });

  it("an ADMIN can never delete accounts", () => {
    expect(deleteUserBlocker({ ...ok, actor: actor("ADMIN") })).toBe("not-allowed");
  });

  it("needs the exact words", () => {
    expect(deleteUserBlocker({ ...ok, confirmation: "" })).toBe("confirm");
    expect(deleteUserBlocker({ ...ok, confirmation: "delete" })).toBe("confirm");
    expect(deleteUserBlocker({ ...ok, confirmation: "delete this organization" })).toBe("confirm");
  });

  it("can't delete yourself or the last enabled OWNER", () => {
    const me = actor("OWNER");
    expect(deleteUserBlocker({ ...ok, actor: me, target: { ...target("OWNER"), id: me.id }, enabledOwners: 2 })).toBe("self");
    expect(deleteUserBlocker({ ...ok, target: target("OWNER"), enabledOwners: 1 })).toBe("last-owner");
  });
});

describe("confirmationMatches", () => {
  it("ignores case and spacing, not words", () => {
    expect(confirmationMatches("DELETE THIS NEWS ITEM", CONFIRM_PHRASES.news)).toBe(true);
    expect(confirmationMatches("delete this news", CONFIRM_PHRASES.news)).toBe(false);
    expect(confirmationMatches(undefined, CONFIRM_PHRASES.news)).toBe(false);
    expect(confirmationMatches(42, CONFIRM_PHRASES.news)).toBe(false);
  });
});
