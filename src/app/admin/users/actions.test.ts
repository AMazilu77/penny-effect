import { beforeEach, describe, expect, it, vi } from "vitest";

// The /admin/users actions: permission first (real rules over a spy), the
// rails' answers as messages, the welcome on promotion, and a failed email
// never failing the role change (D-030).
const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
  changeUserRole: vi.fn(),
  setUserDisabled: vi.fn(),
  deleteUserAccount: vi.fn(),
  sendAdminWelcome: vi.fn(),
  findUnique: vi.fn(),
}));
vi.mock("@/lib/admin", () => ({ requirePermission: mocks.requirePermission }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/user-admin-store", () => ({
  changeUserRole: mocks.changeUserRole,
  setUserDisabled: mocks.setUserDisabled,
  deleteUserAccount: mocks.deleteUserAccount,
}));
vi.mock("@/lib/admin-welcome-send", () => ({ sendAdminWelcome: mocks.sendAdminWelcome }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: mocks.findUnique } } }));

import { can, type Action, type Role } from "@/lib/permissions";
import { changeRole, deleteUser, resendWelcome, setDisabled } from "./actions";

function actAs(role: Role) {
  mocks.requirePermission.mockImplementation(async (action: Action) => {
    if (!can({ id: "owner-1", role, disabled: false }, action)) throw new Error("NEXT_NOT_FOUND");
    return { userId: "owner-1", role, name: "Olive", email: "owner@example.test" };
  });
}

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const promoted = { ok: true, value: { id: "u2", email: "b@example.test", name: "Bo", before: "USER", after: "ADMIN" } };

describe("users actions", () => {
  beforeEach(() => {
    for (const fn of Object.values(mocks)) fn.mockReset();
    actAs("OWNER");
  });

  it("an ADMIN can't change roles, disable, delete or send welcomes: nothing reaches the database", async () => {
    actAs("ADMIN");
    await expect(changeRole(form({ userId: "u2", role: "ADMIN" }))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(changeRole(form({ userId: "u2", role: "OWNER", confirmOwner: "on" }))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(setDisabled(form({ userId: "u2", intent: "disable" }))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(deleteUser(form({ userId: "u2", confirmation: "delete this user" }))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(resendWelcome(form({ userId: "u2" }))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.changeUserRole).not.toHaveBeenCalled();
    expect(mocks.setUserDisabled).not.toHaveBeenCalled();
    expect(mocks.deleteUserAccount).not.toHaveBeenCalled();
    expect(mocks.sendAdminWelcome).not.toHaveBeenCalled();
  });

  it("an OWNER promotes; the welcome goes out after the change", async () => {
    mocks.changeUserRole.mockResolvedValue(promoted);
    mocks.sendAdminWelcome.mockResolvedValue({ status: "sent" });
    await expect(changeRole(form({ userId: "u2", role: "ADMIN", back: "/admin/users?q=bo" }))).rejects.toThrow(
      "REDIRECT /admin/users?q=bo&notice=role-changed-welcome-sent",
    );
    expect(mocks.changeUserRole).toHaveBeenCalledWith({
      actor: { id: "owner-1", label: "Olive <owner@example.test>" },
      targetId: "u2",
      newRole: "ADMIN",
      confirmedOwner: false,
    });
    expect(mocks.sendAdminWelcome).toHaveBeenCalledWith(expect.objectContaining({ id: "u2", role: "ADMIN" }), expect.anything(), "promoted");
  });

  it("a failed or unconfigured email never fails the role change", async () => {
    mocks.changeUserRole.mockResolvedValue(promoted);
    mocks.sendAdminWelcome.mockResolvedValue({ status: "failed", reason: "HTTP 500" });
    await expect(changeRole(form({ userId: "u2", role: "ADMIN" }))).rejects.toThrow("notice=role-changed-welcome-failed");
    mocks.sendAdminWelcome.mockResolvedValue({ status: "not-configured" });
    await expect(changeRole(form({ userId: "u2", role: "ADMIN" }))).rejects.toThrow("notice=role-changed-welcome-off");
  });

  it("no welcome on a demotion", async () => {
    mocks.changeUserRole.mockResolvedValue({ ok: true, value: { ...promoted.value, before: "ADMIN", after: "USER" } });
    await expect(changeRole(form({ userId: "u2", role: "USER" }))).rejects.toThrow("notice=role-changed");
    expect(mocks.sendAdminWelcome).not.toHaveBeenCalled();
  });

  it("passes the OWNER confirmation box through, and shows the rails' answers", async () => {
    mocks.changeUserRole.mockResolvedValue({ ok: false, reason: "last-owner" });
    await expect(changeRole(form({ userId: "u2", role: "OWNER", confirmOwner: "on" }))).rejects.toThrow("error=user-last-owner");
    expect(mocks.changeUserRole).toHaveBeenCalledWith(expect.objectContaining({ newRole: "OWNER", confirmedOwner: true }));
    mocks.changeUserRole.mockResolvedValue({ ok: false, reason: "self" });
    await expect(changeRole(form({ userId: "owner-1", role: "USER" }))).rejects.toThrow("error=user-self");
  });

  it("refuses a role that doesn't exist", async () => {
    await expect(changeRole(form({ userId: "u2", role: "SUPERADMIN" }))).rejects.toThrow("error=user-invalid");
    expect(mocks.changeUserRole).not.toHaveBeenCalled();
  });

  it("never sends the OWNER to another site afterwards", async () => {
    mocks.changeUserRole.mockResolvedValue({ ok: false, reason: "no-change" });
    await expect(changeRole(form({ userId: "u2", role: "USER", back: "https://evil.example/admin/users" }))).rejects.toThrow(
      "REDIRECT /admin/users?error=user-no-change",
    );
    await expect(changeRole(form({ userId: "u2", role: "USER", back: "//evil.example" }))).rejects.toThrow("REDIRECT /admin/users?error=");
  });

  it("disables and re-enables", async () => {
    mocks.setUserDisabled.mockResolvedValue({ ok: true, value: { id: "u2" } });
    await expect(setDisabled(form({ userId: "u2", intent: "disable" }))).rejects.toThrow("notice=user-disabled");
    expect(mocks.setUserDisabled).toHaveBeenCalledWith(expect.objectContaining({ targetId: "u2", disable: true }));
    await expect(setDisabled(form({ userId: "u2", intent: "enable" }))).rejects.toThrow("notice=user-enabled");
  });

  it("resends the welcome only to enabled admins and owners", async () => {
    mocks.findUnique.mockResolvedValue({ id: "u2", email: "b@example.test", name: "Bo", role: "USER", disabledAt: null });
    await expect(resendWelcome(form({ userId: "u2" }))).rejects.toThrow("error=welcome-not-staff");
    mocks.findUnique.mockResolvedValue({ id: "u2", email: "b@example.test", name: "Bo", role: "ADMIN", disabledAt: null });
    mocks.sendAdminWelcome.mockResolvedValue({ status: "sent" });
    await expect(resendWelcome(form({ userId: "u2" }))).rejects.toThrow("notice=welcome-sent");
    expect(mocks.sendAdminWelcome).toHaveBeenCalledWith(expect.objectContaining({ role: "ADMIN" }), expect.anything(), "resent");
  });
});
