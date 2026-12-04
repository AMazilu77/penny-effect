// Database side of the OWNER's account tools at /admin/users (D-030): role
// changes, disabling and deleting accounts. Server-only.
//
// Each change runs in one transaction that first locks every OWNER row
// (SELECT … FOR UPDATE), then re-reads the actor and the target and asks the
// safety rails in src/lib/permissions.ts. The lock makes two OWNERs acting at
// once take turns, so they can't both remove the other and leave no OWNER:
// the second one finds they're no longer an OWNER and is refused. The audit
// row is written in the same transaction as the change.
import type { Prisma } from "@/generated/prisma/client";
import { deleteUserData } from "@/lib/account-store";
import { auditRow, maskEmail, userLabel, type AuditEntry } from "@/lib/audit";
import {
  deleteUserBlocker,
  disableBlocker,
  isPromotion,
  parseRole,
  roleChangeBlocker,
  type AccountChangeBlocker,
  type Actor,
  type Role,
  type TargetUser,
} from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

export type ChangeResult<T> = { ok: true; value: T } | { ok: false; reason: AccountChangeBlocker };

type UserRow = { id: string; role: string; disabledAt: Date | null; email: string | null; name: string | null };
const USER_SELECT = { id: true, role: true, disabledAt: true, email: true, name: true } as const;

/** A user row as the rails see it (an unknown role counts as USER). */
function asTarget(row: UserRow | null): TargetUser | null {
  return row ? { id: row.id, role: parseRole(row.role) ?? "USER", disabled: row.disabledAt !== null } : null;
}

function asActor(row: UserRow | null): Actor | null {
  const t = asTarget(row);
  return t ? { id: t.id, role: t.role, disabled: t.disabled } : null;
}

/** Locks the OWNER rows, then reads what the rails need. */
async function lockAndRead(tx: Prisma.TransactionClient, actorId: string, targetId: string) {
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "role" = 'OWNER' FOR UPDATE`;
  const [actor, target, enabledOwners] = await Promise.all([
    tx.user.findUnique({ where: { id: actorId }, select: USER_SELECT }),
    tx.user.findUnique({ where: { id: targetId }, select: USER_SELECT }),
    tx.user.count({ where: { role: "OWNER", disabledAt: null } }),
  ]);
  return { actor, target, enabledOwners };
}

type Changed = { id: string; email: string | null; name: string | null; before: Role; after: Role };

export async function changeUserRole(input: {
  actor: NonNullable<AuditEntry["actor"]>;
  targetId: string;
  newRole: Role;
  confirmedOwner: boolean;
}): Promise<ChangeResult<Changed>> {
  return prisma.$transaction(async (tx) => {
    const { actor, target, enabledOwners } = await lockAndRead(tx, input.actor.id, input.targetId);
    const blocker = roleChangeBlocker({
      actor: asActor(actor),
      target: asTarget(target),
      newRole: input.newRole,
      enabledOwners,
      confirmedOwner: input.confirmedOwner,
    });
    if (blocker || !target) return { ok: false, reason: blocker ?? "not-found" };
    const before = parseRole(target.role) ?? "USER";
    // Gaining admin access (or becoming an OWNER) shows the welcome note on /admin again.
    const promoted = isPromotion(before, input.newRole);
    await tx.user.update({
      where: { id: target.id },
      data: { role: input.newRole, ...(promoted ? { adminWelcomeDismissedAt: null } : {}) },
      select: { id: true },
    });
    await tx.auditLog.create({
      data: auditRow({
        actor: input.actor,
        action: "user.role_changed",
        target: { type: "user", id: target.id, label: userLabel(target) },
        details: { from: before, to: input.newRole },
      }),
    });
    return { ok: true, value: { id: target.id, email: target.email, name: target.name, before, after: input.newRole } };
  });
}

export async function setUserDisabled(input: {
  actor: NonNullable<AuditEntry["actor"]>;
  targetId: string;
  disable: boolean;
}): Promise<ChangeResult<{ id: string }>> {
  return prisma.$transaction(async (tx) => {
    const { actor, target, enabledOwners } = await lockAndRead(tx, input.actor.id, input.targetId);
    const blocker = disableBlocker({ actor: asActor(actor), target: asTarget(target), disable: input.disable, enabledOwners });
    if (blocker || !target) return { ok: false, reason: blocker ?? "not-found" };
    await tx.user.update({
      where: { id: target.id },
      data: { disabledAt: input.disable ? new Date() : null },
      select: { id: true },
    });
    await tx.auditLog.create({
      data: auditRow({
        actor: input.actor,
        action: input.disable ? "user.disabled" : "user.enabled",
        target: { type: "user", id: target.id, label: userLabel(target) },
        details: { role: parseRole(target.role) ?? "USER" },
      }),
    });
    return { ok: true, value: { id: target.id } };
  });
}

/**
 * Deletes an account for good, the same way a user deleting their own
 * account does (src/lib/account-store.ts): donations are kept but
 * anonymized. The audit row keeps only a masked email of the deleted person.
 */
export async function deleteUserAccount(input: {
  actor: NonNullable<AuditEntry["actor"]>;
  targetId: string;
  confirmation: string;
}): Promise<ChangeResult<{ id: string }>> {
  return prisma.$transaction(async (tx) => {
    const { actor, target, enabledOwners } = await lockAndRead(tx, input.actor.id, input.targetId);
    const blocker = deleteUserBlocker({
      actor: asActor(actor),
      target: asTarget(target),
      enabledOwners,
      confirmation: input.confirmation,
    });
    if (blocker || !target) return { ok: false, reason: blocker ?? "not-found" };
    const donations = await tx.donation.count({ where: { userId: target.id } });
    await deleteUserData(tx, target.id, target.email);
    await tx.auditLog.create({
      data: auditRow({
        actor: input.actor,
        action: "user.deleted",
        target: { type: "user", id: target.id, label: maskEmail(target.email) ?? `user ${target.id}` },
        details: { role: parseRole(target.role) ?? "USER", donationsAnonymized: donations },
      }),
    });
    return { ok: true, value: { id: target.id } };
  });
}
