import { inject } from "@vercel/analytics";
import posthog from "posthog-js";

// Vercel Web Analytics: visits, referrers, countries. No route tracking needed: the landing is one page.
// Here rather than <Analytics /> in layout.tsx to keep all tracking in one place.
inject();

const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;

// Without a key (dev, forks) nothing loads, so local visits never land in our numbers.
if (key) {
  posthog.init(key, {
    // Same-origin proxy (rewrites in next.config.ts) so ad blockers don't drop events and replays.
    api_host: "/ingest",
    ui_host: "https://us.posthog.com",
    // Memory only: no cookie or localStorage, so no consent banner. The cost is that a
    // returning visitor counts as new, which is fine for a one-page landing.
    persistence: "memory",
    capture_pageview: true,
    capture_pageleave: true,
  });
}
