// Who may do what in the admin area (D-030). Every admin page, Server Action
// and admin API route asks `can(actor, action)` here, server-side, with the
// actor's role and disabled flag read from the database on that request
// (src/lib/admin.ts). The UI hides buttons a role can't use, but that is
// only for clarity: the check that counts is the server's.
//
// Pure (no database, no NextAuth), so every rule is unit-tested.

export const ROLES = ["USER", "ADMIN", "OWNER"] as const;
export type Role = (typeof ROLES)[number];

/** Everything the admin area can do, one name per permission. */
export const ACTIONS = [
  "admin.access", // open /admin at all
  "org.edit", // import, link, edit details, categories, location, ratings, IRS fill, hide/show
  "org.verify", // verify and remove verification
  "org.delete", // delete an organization for good
  "news.post",
  "news.edit",
  "news.unpublish", // unpublish and publish again
  "news.delete", // delete a news item for good
  "region.manage",
  "user.view", // the user list: name, email, role, dates, counts (never password hashes)
  "user.changeRole",
  "user.disable", // disable and re-enable accounts
  "user.delete", // delete an account for good
  "user.sendWelcome", // resend the admin welcome email
  "audit.view",
  "settings.edit",
] as const;
export type Action = (typeof ACTIONS)[number];

const ADMIN_ACTIONS: readonly Action[] = [
  "admin.access",
  "org.edit",
  "org.verify",
  "news.post",
  "news.edit",
  "news.unpublish",
  "region.manage",
  "user.view",
];

/** What each role may do. OWNER may do everything. */
export const ROLE_PERMISSIONS: Record<Role, readonly Action[]> = {
  USER: [],
  ADMIN: ADMIN_ACTIONS,
  OWNER: ACTIONS,
};

/** The person acting, as the database has them right now. */
export type Actor = { id: string; role: Role; disabled: boolean };

/** The role from a database value, or null for anything unexpected (treated as no access). */
export function parseRole(value: unknown): Role | null {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value) ? (value as Role) : null;
}

/** ADMIN or OWNER: someone who can open the admin area. */
export function isStaffRole(role: unknown): boolean {
  return role === "ADMIN" || role === "OWNER";
}

const RANK: Record<Role, number> = { USER: 0, ADMIN: 1, OWNER: 2 };

/** Gaining admin access, or becoming an OWNER: when the admin welcome is sent. */
export function isPromotion(before: Role, after: Role): boolean {
  return isStaffRole(after) && RANK[after] > RANK[before];
}

/** The one permission check. No actor, or a disabled one, may do nothing. */
export function can(actor: Actor | null | undefined, action: Action): boolean {
  if (!actor || actor.disabled) return false;
  const role = parseRole(actor.role);
  return role !== null && ROLE_PERMISSIONS[role].includes(action);
}

// ---- Safety rails for changes to accounts ----
// Each returns why the change is refused, or null when it may go ahead.
// `enabledOwners` is how many enabled OWNERs the database has now, counted
// inside the same transaction as the change (src/lib/user-admin-store.ts),
// so two OWNERs acting at once can't leave the site without one.

export type TargetUser = { id: string; role: Role; disabled: boolean };

export type AccountChangeBlocker =
  | "not-allowed" // the actor's role doesn't allow it
  | "not-found" // the account no longer exists
  | "self" // an OWNER can't change their own role, disable or delete themselves
  | "no-change" // already that role, already disabled/enabled
  | "last-owner" // there must always be at least one enabled OWNER
  | "owner-confirm" // making someone an OWNER needs an explicit tick
  | "confirm"; // a permanent delete needs the typed confirmation

/** True when the change would remove an enabled OWNER and none would be left. */
function leavesNoOwner(target: TargetUser, enabledOwners: number): boolean {
  const removesOne = target.role === "OWNER" && !target.disabled;
  return removesOne && enabledOwners - 1 < 1;
}

export function roleChangeBlocker(input: {
  actor: Actor | null;
  target: TargetUser | null;
  newRole: Role;
  enabledOwners: number;
  /** The "give full control" box, required to make someone an OWNER. */
  confirmedOwner: boolean;
}): AccountChangeBlocker | null {
  const { actor, target, newRole } = input;
  if (!can(actor, "user.changeRole")) return "not-allowed";
  // Already covered above (only OWNERs change roles), stated on its own
  // because it matters most: nobody but an OWNER creates another OWNER.
  if (newRole === "OWNER" && actor?.role !== "OWNER") return "not-allowed";
  if (!target) return "not-found";
  if (target.id === actor?.id) return "self";
  if (target.role === newRole) return "no-change";
  if (newRole === "OWNER" && !input.confirmedOwner) return "owner-confirm";
  if (newRole !== "OWNER" && leavesNoOwner(target, input.enabledOwners)) return "last-owner";
  return null;
}

export function disableBlocker(input: {
  actor: Actor | null;
  target: TargetUser | null;
  /** true = disable, false = enable again. */
  disable: boolean;
  enabledOwners: number;
}): AccountChangeBlocker | null {
  const { actor, target, disable } = input;
  if (!can(actor, "user.disable")) return "not-allowed";
  if (!target) return "not-found";
  if (target.id === actor?.id) return "self";
  if (target.disabled === disable) return "no-change";
  if (disable && leavesNoOwner(target, input.enabledOwners)) return "last-owner";
  return null;
}

export function deleteUserBlocker(input: {
  actor: Actor | null;
  target: TargetUser | null;
  enabledOwners: number;
  confirmation: string;
}): AccountChangeBlocker | null {
  const { actor, target } = input;
  if (!can(actor, "user.delete")) return "not-allowed";
  if (!target) return "not-found";
  if (target.id === actor?.id) return "self";
  if (leavesNoOwner(target, input.enabledOwners)) return "last-owner";
  if (!confirmationMatches(input.confirmation, CONFIRM_PHRASES.user)) return "confirm";
  return null;
}

// ---- Typed confirmations for permanent deletes (OWNER only) ----

/** What an OWNER types to confirm a permanent delete. */
export const CONFIRM_PHRASES = {
  user: "delete this user",
  organization: "delete this organization",
  news: "delete this news item",
} as const;

/** Case and surrounding spaces don't matter; the words do. */
export function confirmationMatches(typed: unknown, phrase: string): boolean {
  return typeof typed === "string" && typed.trim().replace(/\s+/g, " ").toLowerCase() === phrase;
}
