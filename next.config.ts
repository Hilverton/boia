import type { NextConfig } from "next";

import { buildCsp } from "./src/lib/csp.ts";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Nonce-based CSP is incompatible with Partial Prerendering (cacheComponents
  // + partialPrefetching), so the policy is static and uses 'unsafe-inline'
  // for script-src. See the CSP guide in node_modules/next/dist/docs.
  async headers() {
    const csp = buildCsp({
      supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
      isDev: process.env.NODE_ENV !== "production",
    });

    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default nextConfig;
