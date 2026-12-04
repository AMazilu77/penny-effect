// The audit log (D-030): who did what to what, and when. Rows are written in
// the same transaction as the change they describe where possible, so a
// change without its row (or a row without its change) can't happen.
// Viewed by OWNERs at /admin/audit.
//
// Never logged: passwords, password hashes, tokens, keys, secrets, or whole
// user records. `details` takes only short scalar values, and keys that look
// secret are dropped (auditDetails below), as a second line of defense.
import type { Prisma } from "@/generated/prisma/client";

/** Every action the log records, with how /admin/audit names it. */
export const AUDIT_ACTIONS = {
  "user.role_changed": "Changed role",
  "user.disabled": "Disabled account",
  "user.enabled": "Re-enabled account",
  "user.deleted": "Deleted account",
  "user.welcome_email": "Admin welcome email",
  "org.verified": "Verified organization",
  "org.unverified": "Removed verification",
  "org.hidden": "Hid organization",
  "org.shown": "Unhid organization",
  "org.deleted": "Deleted organization",
  "news.published": "Published news",
  "news.edited": "Edited news",
  "news.unpublished": "Unpublished news",
  "news.republished": "Published news again",
  "news.deleted": "Deleted news",
  "settings.changed": "Changed admin settings",
} as const;
export type AuditAction = keyof typeof AUDIT_ACTIONS;

/** Groups for the filter on /admin/audit. */
export const AUDIT_GROUPS = {
  users: ["user.role_changed", "user.disabled", "user.enabled", "user.deleted", "user.welcome_email"],
  organizations: ["org.verified", "org.unverified", "org.hidden", "org.shown", "org.deleted"],
  news: ["news.published", "news.edited", "news.unpublished", "news.republished", "news.deleted"],
  settings: ["settings.changed"],
} as const satisfies Record<string, readonly AuditAction[]>;
export type AuditGroup = keyof typeof AUDIT_GROUPS;

export type AuditTargetType = "user" | "organization" | "news" | "settings";

export type AuditDetails = Record<string, string | number | boolean | null>;

export type AuditEntry = {
  /** Who did it: the staff member, with a label copied now (it outlives the account). Null = the system. */
  actor: { id: string; label: string } | null;
  action: AuditAction;
  target: { type: AuditTargetType; id: string | null; label: string | null };
  details?: AuditDetails;
};

/** Keys never stored in `details`, whatever a caller passes. */
const SECRET_KEY = /pass(word)?|hash|token|secret|key|cookie|session|authorization/i;
const MAX_TEXT = 500;
const MAX_KEYS = 12;

/** `details` made safe to store: scalar values only, secrets dropped, long text cut. */
export function auditDetails(details: AuditDetails | undefined): AuditDetails | undefined {
  if (!details) return undefined;
  const safe: AuditDetails = {};
  for (const [key, value] of Object.entries(details).slice(0, MAX_KEYS)) {
    if (SECRET_KEY.test(key)) continue;
    if (typeof value === "string") safe[key] = value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}…` : value;
    else if (typeof value === "number" || typeof value === "boolean" || value === null) safe[key] = value;
  }
  return Object.keys(safe).length > 0 ? safe : undefined;
}

/** How a person is named in the log: "Name <email>", or whichever exists. */
export function userLabel(user: { name?: string | null; email?: string | null; id: string }): string {
  const name = user.name?.trim();
  const email = user.email?.trim();
  if (name && email) return `${name} <${email}>`;
  return name || email || `user ${user.id}`;
}

/**
 * An email with most of the local part hidden ("a•••@example.com"), for the
 * log row of an account that was deleted: enough to recognise a bot burst,
 * without keeping a deleted person's full address.
 */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.lastIndexOf("@");
  if (at <= 0) return "•••";
  return `${email[0]}•••${email.slice(at)}`;
}

/** The row to insert, for prisma.auditLog.create({ data }) (alone or in a transaction). */
export function auditRow(entry: AuditEntry): Prisma.AuditLogCreateInput {
  const details = auditDetails(entry.details);
  return {
    actorId: entry.actor?.id ?? null,
    actorLabel: entry.actor?.label ?? "system",
    action: entry.action,
    targetType: entry.target.type,
    targetId: entry.target.id,
    targetLabel: entry.target.label,
    ...(details ? { details } : {}),
  };
}

/** The label /admin/audit shows for an action name, or the raw name for one it doesn't know. */
export function auditActionLabel(action: string): string {
  return Object.hasOwn(AUDIT_ACTIONS, action) ? AUDIT_ACTIONS[action as AuditAction] : action;
}

/** The audit actor for a signed-in staff member (src/lib/admin.ts's Staff). */
export function auditActor(staff: { userId: string; name: string | null; email: string | null }): NonNullable<AuditEntry["actor"]> {
  return { id: staff.userId, label: userLabel({ id: staff.userId, name: staff.name, email: staff.email }) };
}
