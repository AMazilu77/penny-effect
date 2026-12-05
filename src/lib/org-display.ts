// What a page shows for an organization: our own stored data combined with
// Every.org's live display data (src/lib/everyorg/details.ts).
//
// - Linked to Every.org and Every.org answered for the same EIN: Every.org's
//   name, description, website, logo and cover, and whether it can receive gifts.
// - Linked, but Every.org didn't answer, doesn't know it, or now reports a
//   different EIN: our stored name only, `source: "unavailable"` (the page
//   says details are unavailable), and no Give.
// - Not linked to Every.org (admin entry only): the details an admin entered.
//   No Give, because gifts go through Every.org.
// Pure, so it's unit-tested.
import type { DetailsResult } from "@/lib/everyorg/details";
import { canReceiveFrom } from "@/lib/everyorg/details";
import { safeExternalUrl } from "@/lib/feed";

export type StoredOrgForDisplay = {
  /** Ours: the IRS legal name or what an admin entered. Shown when Every.org can't be reached. */
  name: string;
  ein: string | null;
  everyOrgId: string | null;
  everyOrgSlug?: string | null;
  /** Admin-entered details; used only for organizations not linked to Every.org. */
  description?: string | null;
  website?: string | null;
  logoUrl?: string | null;
};

export type OrgDisplay = {
  name: string;
  description: string | null;
  websiteUrl: string | null;
  hasLogo: boolean;
  hasCover: boolean;
  /** Where the details came from. "unavailable": Every.org couldn't give them just now. */
  source: "everyorg" | "own" | "unavailable";
  /**
   * Offer Give. From cached data, so it can be up to EVERYORG_CACHE_SECONDS
   * old; the Give page and checkout ask Every.org live before taking a gift.
   */
  canGive: boolean;
};

/**
 * What we ask Every.org's API for: its id, else its slug (the API takes
 * either; seeded organizations have only a slug). Null: not linked.
 */
export function everyOrgKey(org: { everyOrgId: string | null; everyOrgSlug?: string | null }): string | null {
  return org.everyOrgId ?? org.everyOrgSlug ?? null;
}

/** `orgDisplay` with the result looked up in a map from `getManyOrgDetails`. */
export function orgDisplayFrom(org: StoredOrgForDisplay, live: ReadonlyMap<string, DetailsResult>): OrgDisplay {
  const key = everyOrgKey(org);
  return orgDisplay(org, key ? live.get(key) : undefined);
}

/** Shown wherever `source` is "unavailable". */
export const DETAILS_UNAVAILABLE = "Details from Every.org are unavailable right now.";

export function orgDisplay(org: StoredOrgForDisplay, result: DetailsResult | undefined): OrgDisplay {
  if (!everyOrgKey(org)) {
    return {
      name: org.name,
      description: org.description ?? null,
      websiteUrl: safeExternalUrl(org.website ?? null),
      hasLogo: Boolean(org.logoUrl),
      hasCover: false,
      source: "own",
      canGive: false,
    };
  }
  const sameNonprofit = result?.state === "ok" && (org.ein === null || result.details.ein === org.ein);
  if (!result || result.state !== "ok" || !sameNonprofit) {
    return { name: org.name, description: null, websiteUrl: null, hasLogo: false, hasCover: false, source: "unavailable", canGive: false };
  }
  const { details } = result;
  return {
    name: details.name,
    description: details.description,
    websiteUrl: details.websiteUrl,
    hasLogo: Boolean(details.logoUrl),
    hasCover: Boolean(details.coverImageUrl),
    source: "everyorg",
    canGive: canReceiveFrom(result, org.ein) === "yes",
  };
}

/** The live image URL for /media/org/<id>/<kind>, or null (same rules as `orgDisplay`). */
export function orgImageUrl(org: StoredOrgForDisplay, result: DetailsResult | undefined, kind: "logo" | "cover"): string | null {
  if (!everyOrgKey(org)) return kind === "logo" ? (org.logoUrl ?? null) : null;
  if (result?.state !== "ok") return null;
  if (org.ein !== null && result.details.ein !== org.ein) return null;
  return kind === "logo" ? result.details.logoUrl : result.details.coverImageUrl;
}
