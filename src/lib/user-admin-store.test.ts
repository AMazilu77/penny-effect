import { beforeEach, describe, expect, it, vi } from "vitest";

// The account-change transactions (D-030) with a fake transaction client:
// the OWNER rows are locked first, the rails see what's in the database
// inside the transaction, and the change and its audit row go together.
const tx = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  user: { findUnique: vi.fn(), count: vi.fn(), update: vi.fn(), delete: vi.fn() },
  auditLog: { create: vi.fn() },
  donation: { count: vi.fn(), updateMany: vi.fn() },
  userInterest: { deleteMany: vi.fn() },
  userLocation: { deleteMany: vi.fn() },
  verificationToken: { deleteMany: vi.fn() },
}));
const order: string[] = [];
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } }));

import { changeUserRole, deleteUserAccount, setUserDisabled } from "@/lib/user-admin-store";

type Row = { id: string; role: string; disabledAt: Date | null; email: string | null; name: string | null };
const owner: Row = { id: "owner-1", role: "OWNER", disabledAt: null, email: "owner@example.test", name: "Olive" };
const actor = { id: "owner-1", label: "Olive <owner@example.test>" };

function db(rows: Row[]) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  tx.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
    order.push("read");
    return byId.get(where.id) ?? null;
  });
  tx.user.count.mockImplementation(async () => rows.filter((r) => r.role === "OWNER" && !r.disabledAt).length);
}

beforeEach(() => {
  order.length = 0;
  for (const group of Object.values(tx)) {
    if (typeof group === "function") group.mockReset();
    else for (const fn of Object.values(group)) fn.mockReset();
  }
  tx.$queryRaw.mockImplementation(async () => {
    order.push("lock");
    return [];
  });
});

describe("changeUserRole", () => {
  it("locks the OWNER rows before reading anything", async () => {
    db([owner, { id: "u2", role: "USER", disabledAt: null, email: "b@example.test", name: "Bo" }]);
    await changeUserRole({ actor, targetId: "u2", newRole: "ADMIN", confirmedOwner: false });
    expect(order[0]).toBe("lock");
    expect(String(tx.$queryRaw.mock.calls[0][0].join("?"))).toMatch(/FOR UPDATE/);
  });

  it("promotes, shows the welcome note again, and records from/to", async () => {
    db([owner, { id: "u2", role: "USER", disabledAt: null, email: "b@example.test", name: "Bo" }]);
    const result = await changeUserRole({ actor, targetId: "u2", newRole: "ADMIN", confirmedOwner: false });
    expect(result).toEqual({ ok: true, value: { id: "u2", email: "b@example.test", name: "Bo", before: "USER", after: "ADMIN" } });
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: "u2" }, data: { role: "ADMIN", adminWelcomeDismissedAt: null }, select: { id: true } });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "user.role_changed", actorId: "owner-1", targetId: "u2", targetLabel: "Bo <b@example.test>", details: { from: "USER", to: "ADMIN" } }),
    });
  });

  it("a demotion doesn't touch the welcome note", async () => {
    db([owner, { id: "u2", role: "ADMIN", disabledAt: null, email: "b@example.test", name: "Bo" }]);
    await changeUserRole({ actor, targetId: "u2", newRole: "USER", confirmedOwner: false });
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: "u2" }, data: { role: "USER" }, select: { id: true } });
  });

  it("refuses an OWNER demoting themselves, and writes nothing", async () => {
    db([owner, { id: "o2", role: "OWNER", disabledAt: null, email: null, name: null }]);
    await expect(changeUserRole({ actor, targetId: "owner-1", newRole: "ADMIN", confirmedOwner: false })).resolves.toEqual({ ok: false, reason: "self" });
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("two OWNERs demoting each other: the second finds they're no longer an OWNER", async () => {
    // After the first transaction committed, owner-1 is an ADMIN; the lock
    // made this second one wait and now read that.
    db([{ ...owner, role: "ADMIN" }, { id: "o2", role: "OWNER", disabledAt: null, email: null, name: null }]);
    await expect(changeUserRole({ actor, targetId: "o2", newRole: "ADMIN", confirmedOwner: false })).resolves.toEqual({ ok: false, reason: "not-allowed" });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it("an actor disabled meanwhile is refused", async () => {
    db([{ ...owner, disabledAt: new Date() }, { id: "u2", role: "USER", disabledAt: null, email: null, name: null }]);
    await expect(changeUserRole({ actor, targetId: "u2", newRole: "ADMIN", confirmedOwner: false })).resolves.toEqual({ ok: false, reason: "not-allowed" });
  });
});

describe("setUserDisabled", () => {
  it("disables someone and records it", async () => {
    db([owner, { id: "u2", role: "USER", disabledAt: null, email: "b@example.test", name: null }]);
    await expect(setUserDisabled({ actor, targetId: "u2", disable: true })).resolves.toEqual({ ok: true, value: { id: "u2" } });
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: "u2" }, data: { disabledAt: expect.any(Date) }, select: { id: true } });
    expect(tx.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "user.disabled", targetLabel: "b@example.test" }) });
  });

  it("re-enables", async () => {
    db([owner, { id: "u2", role: "USER", disabledAt: new Date(), email: null, name: "Bo" }]);
    await setUserDisabled({ actor, targetId: "u2", disable: false });
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: "u2" }, data: { disabledAt: null }, select: { id: true } });
    expect(tx.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "user.enabled" }) });
  });

  it("can't disable yourself", async () => {
    db([owner]);
    await expect(setUserDisabled({ actor, targetId: "owner-1", disable: true })).resolves.toEqual({ ok: false, reason: "self" });
  });
});

describe("deleteUserAccount", () => {
  it("deletes like a self-deletion (donations anonymized) and keeps only a masked email in the log", async () => {
    db([owner, { id: "u2", role: "USER", disabledAt: null, email: "bot123@mailinator.com", name: "Bot" }]);
    tx.donation.count.mockResolvedValue(2);
    await expect(deleteUserAccount({ actor, targetId: "u2", confirmation: "delete this user" })).resolves.toEqual({ ok: true, value: { id: "u2" } });
    expect(tx.donation.updateMany).toHaveBeenCalledWith({ where: { userId: "u2" }, data: { userId: null, userDeletedAt: expect.any(Date), message: null } });
    expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: "u2" } });
    const data = tx.auditLog.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ action: "user.deleted", targetLabel: "b•••@mailinator.com", details: { role: "USER", donationsAnonymized: 2 } });
    expect(JSON.stringify(data)).not.toContain("bot123");
  });

  it("without the typed words, nothing is deleted", async () => {
    db([owner, { id: "u2", role: "USER", disabledAt: null, email: null, name: null }]);
    await expect(deleteUserAccount({ actor, targetId: "u2", confirmation: "delete" })).resolves.toEqual({ ok: false, reason: "confirm" });
    expect(tx.user.delete).not.toHaveBeenCalled();
  });
});
