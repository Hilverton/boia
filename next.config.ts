import type { NextConfig } from "next";

import { buildCsp } from "./src/lib/csp.ts";
import { r2BucketName, r2Endpoint } from "./src/lib/object-storage-rules.ts";

/**
 * Signed R2 media (the account's S3 endpoint, path-style: /<bucket>/<key>) and the Runware CDN are
 * the only remote image origins. Without a valid R2_ACCOUNT_ID the R2 host falls back to the
 * wildcard, as the Supabase host did before.
 */
function imageRemotePatterns() {
  const endpoint = r2Endpoint(process.env.R2_ACCOUNT_ID, process.env.R2_JURISDICTION);
  const bucket = r2BucketName(process.env.R2_BUCKET);
  const r2Host = endpoint ? new URL(endpoint).hostname : "**.r2.cloudflarestorage.com";
  return [
    { protocol: "https" as const, hostname: "**.runware.ai", pathname: "/**" },
    {
      protocol: "https" as const,
      hostname: r2Host,
      pathname: endpoint && bucket ? `/${bucket}/**` : "/**",
    },
  ];
}

const nextConfig: NextConfig = {
  /* config options here */
  images: {
    remotePatterns: imageRemotePatterns(),
    qualities: [75, 100],
  },
  cacheComponents: true,
  partialPrefetching: true,
  // Endereços antigos. Temporários (307, não cacheados): a query string é preservada.
  async redirects() {
    return [
      { source: "/conheca", destination: "/", permanent: false },
      { source: "/login", destination: "/app/login", permanent: false },
      { source: "/signup", destination: "/app/signup", permanent: false },
      { source: "/galeria", destination: "/app/galeria", permanent: false },
      { source: "/favoritos", destination: "/app/favoritos", permanent: false },
      { source: "/elementos", destination: "/app/elementos", permanent: false },
      { source: "/skills", destination: "/app/skills", permanent: false },
      { source: "/ajuda", destination: "/app/ajuda", permanent: false },
      { source: "/billing", destination: "/app/billing", permanent: false },
      { source: "/projetos/:id", destination: "/app/projetos/:id", permanent: false },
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
  // Nonce-based CSP is incompatible with Partial Prerendering (cacheComponents
  // + partialPrefetching), so the policy is static and uses 'unsafe-inline'
  // for script-src. See the CSP guide in node_modules/next/dist/docs.
  async headers() {
    const csp = buildCsp({
      supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
      r2Origin: r2Endpoint(process.env.R2_ACCOUNT_ID, process.env.R2_JURISDICTION) ?? undefined,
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
