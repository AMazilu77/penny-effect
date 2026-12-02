// How long Every.org display data (names, logos, descriptions, whether a
// nonprofit can receive donations) may be cached. One value for the whole
// app: page data (Next.js fetch cache) and the logo/cover images we serve.
//
// Every.org's terms (2026-12-01): we may store only their id, slug and EIN;
// everything else is fetched from their API when shown. A short cache keeps
// pages fast and within their rate limit (100 requests/minute per key).
//
// Set EVERYORG_CACHE_SECONDS in the environment to change it:
//   - default and maximum: 3600 (1 hour)
//   - 0: no caching at all (every page view asks Every.org; use only if
//     Every.org requires it, and watch the rate limit)
// The Give page and checkout start always ask Every.org live, whatever this is.

export const EVERYORG_CACHE_MAX_SECONDS = 3600;

/** Reads the setting: whole seconds from 0 to 3600; anything else means the default (3600). */
export function parseCacheSeconds(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return EVERYORG_CACHE_MAX_SECONDS;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) return EVERYORG_CACHE_MAX_SECONDS;
  return Math.min(n, EVERYORG_CACHE_MAX_SECONDS);
}

/** Seconds Every.org display data may be cached (0 = never). */
export function everyOrgCacheSeconds(): number {
  return parseCacheSeconds(process.env.EVERYORG_CACHE_SECONDS);
}
