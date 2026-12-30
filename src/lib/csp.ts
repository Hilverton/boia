/**
 * Pure Content-Security-Policy builder.
 *
 * No environment reads and no I/O live here: callers pass in the values that
 * depend on the deployment (the Supabase URL, the R2 origin, dev mode, an optional nonce).
 * Keeping it pure makes the policy testable without a Next.js request.
 */

/**
 * Runware is the only external image/video host the app loads. The media
 * arrives on the Runware CDN (a subdomain of runware.ai) and the browser both
 * renders it (<img>/<video>) and fetches it (PromptComposer, CreateElementModal),
 * so the host must be allowed in img-src, media-src and connect-src.
 */
const RUNWARE_HOST = "https://*.runware.ai";

export interface CspOptions {
  /**
   * Value of NEXT_PUBLIC_SUPABASE_URL (e.g. https://my-project.supabase.co). Only connect-src
   * takes it: Supabase Auth and Realtime. Media no longer comes from Supabase Storage.
   */
  supabaseUrl?: string;
  /**
   * Origin of the R2 S3 endpoint, `https://<account>.r2.cloudflarestorage.com` (see r2Endpoint).
   * Signed media URLs point there, so it goes into img-src, media-src and connect-src.
   */
  r2Origin?: string;
  /**
   * Per-request nonce. When present, script-src uses the nonce instead of
   * 'unsafe-inline'. The production config omits it (see next.config.ts):
   * cacheComponents/partialPrefetching enable PPR, which is incompatible
   * with nonce-based CSP.
   */
  nonce?: string;
  /** Adds 'unsafe-eval' to script-src for React's dev-time debugging. */
  isDev?: boolean;
}

/** Returns the http(s) origin (scheme + host) or null for anything else. */
function httpOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  // URL.origin drops credentials, path, query and fragment — no secret leaks.
  return url.origin;
}

/** https -> wss, http -> ws, for Supabase Realtime connections. */
function toWebSocketOrigin(origin: string): string {
  return origin.replace(/^http/, "ws");
}

export function buildCsp(options: CspOptions = {}): string {
  const { nonce, isDev = false } = options;
  const supabaseOrigin = httpOrigin(options.supabaseUrl);
  const r2Origin = httpOrigin(options.r2Origin);

  const mediaSources = ["'self'", "data:", "blob:"];
  // Supabase is reached by the browser for Auth and Realtime only.
  const connectSources = ["'self'"];
  if (supabaseOrigin) {
    connectSources.push(supabaseOrigin, toWebSocketOrigin(supabaseOrigin));
  }
  mediaSources.push(RUNWARE_HOST);
  // The browser fetches the Runware media itself (a fresh generation still
  // points at the Runware CDN), so the host also belongs in connect-src.
  connectSources.push(RUNWARE_HOST);
  // Signed R2 URLs: rendered by <img>/<video> and fetched by the browser.
  if (r2Origin) {
    mediaSources.push(r2Origin);
    connectSources.push(r2Origin);
  }

  const scriptSources = ["'self'"];
  scriptSources.push(nonce ? `'nonce-${nonce}'` : "'unsafe-inline'");
  if (isDev) scriptSources.push("'unsafe-eval'");

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSources.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${mediaSources.join(" ")}`,
    `media-src ${mediaSources.join(" ")}`,
    `connect-src ${connectSources.join(" ")}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];

  return `${directives.join("; ")};`;
}
