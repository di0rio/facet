import { withInternationalization } from "better-intl/next";
import type { NextConfig } from "next";

// No cacheComponents: better-intl reads the locale cookie in the root layout, and with Cache
// Components that request-time read would need a Suspense boundary around the whole page.
const nextConfig: NextConfig = {
  reactStrictMode: true,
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
