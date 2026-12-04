// Who may use the admin area, and for what. Kept free of database and
// NextAuth calls so it can be unit-tested; src/lib/admin.ts feeds it the
// user as the database has them on this request.
import { can, parseRole, type Action, type Actor } from "@/lib/permissions";

export type AdminAccess =
  | { ok: true; actor: Actor }
  | { ok: false; reason: "signed-out" | "not-admin" | "forbidden" };

/** The user's row as read for an access check. Undefined/null when the user no longer exists. */
export type AccessRow = { role: string; disabledAt: Date | null } | null | undefined;

/**
 * Decides access from the session's user id and the user's role and disabled
 * flag currently in the database (never the role in the sign-in token, which
 * can be stale). So a demotion or a disable takes effect on the very next
 * page or action.
 *
 * - "signed-out": no session.
 * - "not-admin": not staff at all (or disabled, or deleted): the admin area
 *   answers 404, so it doesn't advertise itself.
 * - "forbidden": staff, but this action needs a higher role (an ADMIN on an
 *   OWNER-only page).
 */
export function decideAccess(userId: string | null | undefined, row: AccessRow, action: Action): AdminAccess {
  if (!userId) return { ok: false, reason: "signed-out" };
  const role = parseRole(row?.role);
  if (!row || !role) return { ok: false, reason: "not-admin" };
  const actor: Actor = { id: userId, role, disabled: row.disabledAt !== null };
  if (!can(actor, "admin.access")) return { ok: false, reason: "not-admin" };
  if (!can(actor, action)) return { ok: false, reason: "forbidden" };
  return { ok: true, actor };
}
