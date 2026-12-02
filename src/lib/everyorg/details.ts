// Every.org display data, fetched when shown and never stored (Every.org's
// terms, 2026-12-01: we may keep only their id, slug and EIN). Names, logos,
// cover images, descriptions, websites and "can receive donations" come from
// here.
//
// Every function here returns a result instead of throwing, so a slow or
// failing Every.org can never break a page or a list: the caller shows the
// organization with our own data and a "details unavailable" state.
// The client is passed in, so tests use a fake (no network).
import { unstable_rethrow } from "next/navigation";
import { parseEveryOrgAddress } from "@/lib/us-address";
import type { EveryOrgClient, RequestOptions } from "./client";

/** What we show from Every.org for one nonprofit. */
export type EveryOrgDetails = {
  everyOrgId: string;
  slug: string;
  ein: string | null;
  name: string;
  description: string | null;
  websiteUrl: string | null;
  logoUrl: string | null;
  coverImageUrl: string | null;
  profileUrl: string | null;
  /** Every.org says it can accept donations right now. */
  canReceiveDonations: boolean;
  /** Every.org cause slugs, used only to suggest our categories on import. */
  causes: string[];
  /**
   * The state in Every.org's address, used only to pick which state's IRS
   * file to search (src/lib/irs). Never stored or shown.
   */
  stateHint: string | null;
};

export type DetailsResult =
  | { state: "ok"; details: EveryOrgDetails }
  /** Every.org doesn't know this id (any more). */
  | { state: "not-found" }
  /** Every.org didn't answer in time, refused (rate limit), or sent something unexpected. */
  | { state: "unavailable" };

type DetailsClient = Pick<EveryOrgClient, "getNonprofit">;

/** Display data for one Every.org id. Never throws. */
export async function fetchDetails(client: DetailsClient, everyOrgId: string, options: RequestOptions = {}): Promise<DetailsResult> {
  try {
    const np = await client.getNonprofit(everyOrgId, options);
    if (!np) return { state: "not-found" };
    return {
      state: "ok",
      details: {
        everyOrgId: np.everyOrgId,
        slug: np.slug,
        ein: np.ein,
        name: np.name,
        description: np.description,
        websiteUrl: np.websiteUrl,
        logoUrl: np.logoUrl,
        coverImageUrl: np.coverImageUrl,
        profileUrl: np.profileUrl,
        canReceiveDonations: np.isDisbursable,
        causes: np.causes,
        stateHint: parseEveryOrgAddress(np.locationAddress)?.state ?? null,
      },
    };
  } catch (error) {
    unstable_rethrow(error);
    return { state: "unavailable" };
  }
}

/**
 * Display data for many ids, at most `concurrency` requests at a time (so a
 * list of 40 organizations doesn't fire 40 requests at once). Duplicate ids
 * are fetched once. Never throws; every id gets a result.
 */
export async function fetchManyDetails(
  getOne: (everyOrgId: string) => Promise<DetailsResult>,
  everyOrgIds: readonly string[],
  concurrency = 6,
): Promise<Map<string, DetailsResult>> {
  const ids = [...new Set(everyOrgIds)];
  const results = new Map<string, DetailsResult>();
  let next = 0;
  async function worker() {
    while (next < ids.length) {
      const id = ids[next++];
      try {
        results.set(id, await getOne(id));
      } catch (error) {
        unstable_rethrow(error);
        results.set(id, { state: "unavailable" });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, concurrency), ids.length) }, worker));
  return results;
}

/**
 * Whether a gift can be offered right now, from a result fetched live:
 * - "yes": Every.org knows it, it's the same registered nonprofit (EIN) we
 *   verified, and it can receive donations;
 * - "no": Every.org says it can't, doesn't know it, or it's now a different EIN;
 * - "unknown": Every.org didn't answer, so we can't tell. Treated as "not now".
 */
export function canReceiveFrom(result: DetailsResult, ourEin: string | null): "yes" | "no" | "unknown" {
  if (result.state === "unavailable") return "unknown";
  if (result.state === "not-found") return "no";
  const { details } = result;
  if (ourEin !== null && details.ein !== ourEin) return "no";
  return details.canReceiveDonations ? "yes" : "no";
}
