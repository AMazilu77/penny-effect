// Server-side access to Every.org display data for pages and routes.
//
// - `getOrgDetails`: cached for EVERYORG_CACHE_SECONDS (Next.js fetch cache,
//   at most 1 hour; 0 = not cached), and fetched once per page render
//   (React `cache`) however many components ask.
// - `checkCanReceiveLive`: never cached. Used right before offering or
//   starting a gift.
import { cache } from "react";
import { createEveryOrgClient } from "./client";
import { everyOrgCacheSeconds } from "./config";
import { canReceiveFrom, fetchDetails, fetchManyDetails, type DetailsResult } from "./details";

/** Pages wait at most this long for Every.org before showing "details unavailable". */
const DISPLAY_TIMEOUT_MS = 4_000;

export const getOrgDetails = cache(
  (everyOrgId: string): Promise<DetailsResult> =>
    fetchDetails(createEveryOrgClient(), everyOrgId, { revalidate: everyOrgCacheSeconds(), timeoutMs: DISPLAY_TIMEOUT_MS }),
);

/** Display data for every Every.org id given (ids may repeat or be null). */
export function getManyOrgDetails(everyOrgIds: readonly (string | null)[]): Promise<Map<string, DetailsResult>> {
  return fetchManyDetails(getOrgDetails, everyOrgIds.filter((id): id is string => Boolean(id)));
}

/** Every.org's details asked now, never cached (for the Give page and checkout). */
export function getOrgDetailsLive(everyOrgId: string): Promise<DetailsResult> {
  return fetchDetails(createEveryOrgClient(), everyOrgId);
}

/** Asks Every.org now (no cache) whether this nonprofit can receive a gift. */
export async function checkCanReceiveLive(everyOrgId: string | null, ourEin: string | null): Promise<"yes" | "no" | "unknown"> {
  if (!everyOrgId) return "no";
  return canReceiveFrom(await getOrgDetailsLive(everyOrgId), ourEin);
}
