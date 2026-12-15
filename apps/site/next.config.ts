import { withInternationalization } from "better-intl/next";
import type { NextConfig } from "next";

// No cacheComponents: better-intl reads the locale cookie in the root layout, and with Cache
// Components that request-time read would need a Suspense boundary around the whole page.
// Headers that never change per request; the CSP needs a nonce, so it lives in src/proxy.ts.
const SECURITY_HEADERS = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  // Next 16 only serves quality 75 unless told otherwise; the app screenshot needs more for its small text.
  images: { qualities: [75, 95] },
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
