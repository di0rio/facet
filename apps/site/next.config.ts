import { withInternationalization } from "better-intl/next";
import type { NextConfig } from "next";

// No cacheComponents: better-intl reads the locale cookie in the root layout, and with Cache
// Components that request-time read would need a Suspense boundary around the whole page.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  // PostHog proxy (see instrumentation-client.ts); its API paths end in a slash.
  skipTrailingSlashRedirect: true,
  async rewrites() {
    return [
      { source: "/ingest/static/:path*", destination: "https://us-assets.i.posthog.com/static/:path*" },
      { source: "/ingest/:path*", destination: "https://us.i.posthog.com/:path*" },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withInternationalization(nextConfig);
