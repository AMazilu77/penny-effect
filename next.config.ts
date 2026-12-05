import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Only our own /media routes, which serve image URLs looked up by id in
    // our database or Every.org's API (src/lib/media.ts). No remotePatterns: allowing arbitrary
    // remote hosts would turn the optimizer into an open proxy.
    localPatterns: [{ pathname: "/media/**" }],
    // How long the optimizer may keep a resized image. Every.org logos and
    // covers may be cached for at most an hour (src/lib/everyorg/config.ts),
    // so no longer than that (Next 16's default is 4 hours).
    minimumCacheTTL: 3600,
  },
  async redirects() {
    return [
      // The old mock charity search was replaced by Discover (Milestone 2).
      // Temporary (307), so the path can be reused later.
      { source: "/charities", destination: "/discover", permanent: false },
    ];
  },
};

export default nextConfig;
