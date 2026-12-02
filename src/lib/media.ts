// Serving remote images through our own routes (/media/...). A route never
// takes a URL from the request: it looks one up by id, either stored in our
// database (news images, admin-entered logos) or from Every.org's API for that
// organization (logos and covers, which we may not store), and fetches only
// that, with the SSRF rules in safe-fetch.ts. Visitors' browsers never contact
// third-party hosts, and Next's image optimizer only ever sees our own
// /media paths (next.config.ts → images.localPatterns), so it can't be used
// as an open proxy.
import { IMAGE_MAX_BYTES, IMAGE_TYPES } from "@/lib/news-image";
import { safeFetch } from "@/lib/safe-fetch";

const ONE_DAY = 60 * 60 * 24;

export function notFound(): Response {
  return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
}

/**
 * Fetches an image URL we looked up and returns it as our own response, or a 404.
 * `maxAgeSeconds`: how long browsers and Vercel's CDN may keep it (default a
 * day; Every.org images follow EVERYORG_CACHE_SECONDS, and 0 means no caching).
 */
export async function serveStoredImage(url: string | null, maxAgeSeconds: number = ONE_DAY): Promise<Response> {
  if (!url) return notFound();
  try {
    const image = await safeFetch(url, { maxBytes: IMAGE_MAX_BYTES, accept: IMAGE_TYPES, timeoutMs: 8000 });
    return new Response(new Uint8Array(image.body), {
      headers: {
        "Content-Type": image.contentType,
        // Cached by browsers and Vercel's CDN for at most maxAgeSeconds, so a
        // changed or removed image is re-checked (type, size) after that.
        "Cache-Control":
          maxAgeSeconds > 0
            ? `public, max-age=${maxAgeSeconds}, s-maxage=${maxAgeSeconds}${maxAgeSeconds >= ONE_DAY ? `, stale-while-revalidate=${7 * ONE_DAY}` : ""}`
            : "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch {
    // Never pass on the remote host's error details.
    return notFound();
  }
}
