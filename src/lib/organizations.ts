// Which organizations regular users see (D-012). One definition, used by
// every user-facing query (donation form, donate API, feed, Discover).
// Admin pages see everything.
import type { Prisma } from "@/generated/prisma/client";

/**
 * Visible to users: ACTIVE, reviewed by an admin, and has an EIN. Anything
 * else is hidden (never deleted: past donations still show in the donor's
 * own history).
 *
 * Whether Every.org can send it a gift right now isn't stored (Every.org's
 * terms, 2026-12-01): pages show Give from Every.org's live data, and the
 * Give page and checkout ask Every.org again before taking a gift.
 */
export const VISIBLE_ORGANIZATION_WHERE = {
  status: "ACTIVE",
  verifiedAt: { not: null },
  ein: { not: null },
} satisfies Prisma.OrganizationWhereInput;

/** The same rule for an organization already loaded. */
export function isVisibleOrganization(org: { status: "ACTIVE" | "HIDDEN"; verifiedAt: Date | null; ein: string | null }): boolean {
  return org.status === "ACTIVE" && org.verifiedAt !== null && org.ein !== null;
}
