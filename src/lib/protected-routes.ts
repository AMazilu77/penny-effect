// Pages that require a signed-in user. `src/proxy.ts` redirects signed-out
// visitors on these paths (and anything under them) to /signin.
// API routes are not listed here: each handler checks the session itself.
// /admin is only "signed in" here: the admin pages check the role in the
// database themselves and show everyone else a 404 (src/lib/admin.ts). The
// proxy doesn't check the role, because the one in the sign-in token can be
// stale and a promotion or demotion must take effect at once (D-030).
export const PROTECTED_PREFIXES = ["/dashboard", "/donations", "/feed", "/following", "/give", "/inbox", "/onboarding", "/profile", "/admin"] as const;

function matchesPrefix(pathname: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/** True for "/feed" and "/feed/anything", but not for look-alikes such as "/feedback". */
export function isProtectedPath(pathname: string): boolean {
  return matchesPrefix(pathname, PROTECTED_PREFIXES);
}
