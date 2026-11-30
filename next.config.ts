import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const nextConfig: NextConfig = {
  // Pages slide in and out as a phone app's do, through the browser's View
  // Transitions (app/template.tsx, globals.css). Without them a page just appears.
  // A page the phone has seen in the last 30 seconds opens straight from what
  // it kept, without asking the server again (FreshAfterSave drops them after
  // a save, so nothing saved shows the old way).
  experimental: { viewTransition: true, staleTimes: { dynamic: 30 } },
  // Error reporting in the browser (instrumentation-client.ts) needs Sentry's
  // address at build time; it's the same SENTRY_DSN the server uses, and isn't
  // a secret.
  // The platform's own name and address, for the "Made with" badge on shared
  // images (lib/brand.tsx): read at build time, like the DSN.
  env: {
    NEXT_PUBLIC_SENTRY_DSN: process.env.SENTRY_DSN?.trim() ?? "",
    NEXT_PUBLIC_PLATFORM_NAME: process.env.PLATFORM_NAME?.trim() ?? "",
    NEXT_PUBLIC_ROOT_DOMAIN: process.env.ROOT_DOMAIN?.trim() ?? "",
  },
  // The drill pack's session-plan files are read from disk by this route.
  outputFileTracingIncludes: {
    "/api/training/files": ["./drill-pack/files/**/*"],
  },
  // The players' Training Hub is one self-contained page in public/; serve it
  // at /training-hub as well as /training-hub/index.html. Financial Admin is
  // the same, at /finance.
  async rewrites() {
    return [
      { source: "/training-hub", destination: "/training-hub/index.html" },
      { source: "/finance", destination: "/finance/index.html" },
    ];
  },
  // The coaches' tools moved under /admin (Coach Admin) — keep the old links
  // working for anyone who bookmarked them. Query strings (?key=…) are
  // forwarded automatically.
  async redirects() {
    return [
      { source: "/kit/admin", destination: "/admin/kit", permanent: false },
      { source: "/kit/:team/admin", destination: "/admin/kit/:team", permanent: false },
      { source: "/camera", destination: "/admin/camera", permanent: false },
      { source: "/stats", destination: "/admin/stats", permanent: false },
      {
        source: "/stats/presentation",
        destination: "/admin/stats/presentation",
        permanent: false,
      },
    ];
  },
};

// Sentry's build step uploads the browser code's source maps, so error reports
// show the real file and line rather than minified chunks. It needs
// SENTRY_AUTH_TOKEN (an organization token from sentry.io, Settings → Auth
// Tokens) in the build's environment; without it the build carries on with no
// upload. The maps are deleted after upload, so they're never served publicly.
export default withSentryConfig(nextConfig, {
  org: "grassroots-club-hub",
  project: "javascript-nextjs",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  widenClientFileUpload: true,
  telemetry: false,
  silent: !process.env.SENTRY_AUTH_TOKEN,
});
