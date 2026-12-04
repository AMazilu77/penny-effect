// Keeps sign-in sessions in step with the database (D-030). Sessions are
// JWTs (a signed cookie), so on their own they'd keep working after an
// account is disabled or deleted, and keep a stale role. NextAuth's jwt
// callback (src/lib/auth.ts) runs on every server-side session read and asks
// these. Pure, so it's unit-tested.
import { parseRole, type Role } from "@/lib/permissions";

/** Error code the sign-in page shows as "this account is disabled" (src/lib/auth-errors.ts). */
export const ACCOUNT_DISABLED_ERROR = "AccountDisabled";

/**
 * Thrown from the jwt callback to end a session. NextAuth then treats the
 * visitor as signed out (getServerSession returns null) and clears the cookie
 * on the next /api/auth/session call. The message holds no user data.
 */
export class SessionEndedError extends Error {
  constructor() {
    super("Session ended: the account is disabled or no longer exists");
    this.name = "SessionEndedError";
  }
}

/** True for a SessionEndedError, also after NextAuth's logger turned it into a plain object. */
export function isSessionEnded(value: unknown): boolean {
  if (value instanceof SessionEndedError) return true;
  if (typeof value !== "object" || value === null) return false;
  const v = value as { name?: unknown; error?: unknown };
  return v.name === "SessionEndedError" || (v.error !== undefined && isSessionEnded(v.error));
}

export type SessionRow = { role: string; disabledAt: Date | null } | null | undefined;

/**
 * The role to keep in the session, read from the database on this request.
 * Throws SessionEndedError when the account was deleted or is disabled, so
 * the session stops working at once. A promotion or demotion shows up here
 * too, on the next request.
 */
export function sessionRoleFromDb(row: SessionRow): Role {
  if (!row || row.disabledAt !== null) throw new SessionEndedError();
  return parseRole(row.role) ?? "USER";
}

/**
 * Whether a sign-in (password or Google) must be refused: only for an
 * existing account that is disabled. A first Google sign-in has no row yet.
 */
export function signInRefused(row: { disabledAt: Date | null } | null | undefined): boolean {
  return row?.disabledAt != null;
}
