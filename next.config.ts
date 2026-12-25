import type { NextConfig } from "next";

import { buildCsp } from "./src/lib/csp.ts";

/** Signed Supabase media and Runware CDN are the only remote image origins. */
function imageRemotePatterns() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  let supabaseHost = "**.supabase.co";
  if (supabaseUrl) {
    try {
      supabaseHost = new URL(supabaseUrl).hostname;
    } catch {
      // Keep the default wildcard when the env value is not a valid URL.
    }
  }
  return [
    { protocol: "https" as const, hostname: "**.runware.ai", pathname: "/**" },
    {
      protocol: "https" as const,
      hostname: supabaseHost,
      pathname: "/storage/v1/object/sign/**",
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
