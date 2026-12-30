import assert from "node:assert/strict";
import test from "node:test";

import { buildCsp } from "./csp.ts";

function directive(csp: string, name: string): string {
  const found = csp
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name} `));
  assert.ok(found, `missing ${name} directive in: ${csp}`);
  return found;
}

function sources(csp: string, name: string): string[] {
  return directive(csp, name).split(" ").slice(1);
}

test("buildCsp: a per-request nonce is included in script-src and replaces unsafe-inline", () => {
  const csp = buildCsp({ nonce: "n0nc3", supabaseUrl: "https://abc.supabase.co" });
  assert.ok(sources(csp, "script-src").includes("'nonce-n0nc3'"));
  assert.ok(!sources(csp, "script-src").includes("'unsafe-inline'"));
});

test("buildCsp: without a nonce, script-src allows unsafe-inline (cacheComponents fallback)", () => {
  const csp = buildCsp({ supabaseUrl: "https://abc.supabase.co" });
  assert.ok(sources(csp, "script-src").includes("'self'"));
  assert.ok(sources(csp, "script-src").includes("'unsafe-inline'"));
});

test("buildCsp: the Supabase origin is derived from the NEXT_PUBLIC_SUPABASE_URL value, for connect-src only", () => {
  const csp = buildCsp({
    supabaseUrl: "https://abc.supabase.co/storage/v1/object/public?x=1",
  });
  const origin = "https://abc.supabase.co";
  const wss = "wss://abc.supabase.co";
  const connect = sources(csp, "connect-src");
  assert.ok(connect.includes("'self'"));
  assert.ok(connect.includes(origin), "connect-src must allow the Supabase https origin (Auth)");
  assert.ok(connect.includes(wss), "connect-src must allow the Supabase wss origin (Realtime)");
  // Media is no longer served by Supabase Storage, so the Supabase origin is not an image source.
  for (const name of ["img-src", "media-src"]) {
    const list = sources(csp, name);
    assert.ok(!list.includes(origin), `${name} must not allow ${origin} once Storage is on R2`);
    assert.ok(list.includes("'self'"));
    assert.ok(list.includes("data:"));
    assert.ok(list.includes("blob:"));
  }
  assert.ok(!csp.includes("storage/v1"), "no path from the Supabase URL may leak into the CSP");
  assert.ok(!csp.includes("x=1"), "no query from the Supabase URL may leak into the CSP");
});

test("buildCsp: the R2 origin is allowed in img-src, media-src and connect-src", () => {
  const r2 = "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com";
  const csp = buildCsp({ supabaseUrl: "https://abc.supabase.co", r2Origin: r2 });
  for (const name of ["img-src", "media-src", "connect-src"]) {
    assert.ok(sources(csp, name).includes(r2), `${name} must allow the R2 origin`);
  }
  assert.ok(sources(csp, "connect-src").includes("https://abc.supabase.co"), "Auth keeps its connect-src");
});

test("buildCsp: without an R2 origin, no R2 host appears in the policy", () => {
  const csp = buildCsp({ supabaseUrl: "https://abc.supabase.co" });
  assert.ok(!csp.includes("r2.cloudflarestorage.com"));
});

test("buildCsp: an R2 value that is not an http(s) origin is ignored, so it cannot add directives", () => {
  for (const bad of ["not a url", "javascript:alert(1)", "https://x.example; script-src *"]) {
    const csp = buildCsp({ r2Origin: bad });
    assert.ok(!csp.includes("example"), `accepted ${bad}`);
    assert.ok(!csp.includes("script-src *"));
    assert.deepEqual(sources(csp, "img-src"), ["'self'", "data:", "blob:", "https://*.runware.ai"]);
  }
});

test("buildCsp: an invalid or non-http Supabase URL is ignored", () => {
  for (const bad of ["not a url", "javascript:alert(1)", "data:text/plain,hi"]) {
    const csp = buildCsp({ supabaseUrl: bad });
    assert.ok(!csp.includes("javascript:"));
    assert.ok(!csp.includes("data:text/plain"));
    // The invalid URL contributes no Supabase origin: only 'self' and the
    // always-present Runware host are left.
    assert.deepEqual(sources(csp, "connect-src"), ["'self'", "https://*.runware.ai"]);
    assert.ok(!sources(csp, "img-src").includes("wss://"));
  }
});

test("buildCsp: the Runware media host is allowed for images and video", () => {
  const csp = buildCsp({ supabaseUrl: "https://abc.supabase.co" });
  for (const name of ["img-src", "media-src"]) {
    assert.ok(sources(csp, name).includes("https://*.runware.ai"));
  }
});

test("buildCsp: the Runware media host is allowed in connect-src (the browser fetches it)", () => {
  const csp = buildCsp({ supabaseUrl: "https://abc.supabase.co" });
  assert.ok(
    sources(csp, "connect-src").includes("https://*.runware.ai"),
    "connect-src must allow the Runware CDN: PromptComposer and CreateElementModal fetch the media",
  );
});

test("buildCsp: development adds unsafe-eval to script-src only", () => {
  const csp = buildCsp({ isDev: true, supabaseUrl: "https://abc.supabase.co" });
  assert.ok(sources(csp, "script-src").includes("'unsafe-eval'"));
  for (const name of ["default-src", "style-src", "img-src", "media-src", "connect-src"]) {
    assert.ok(!sources(csp, name).includes("'unsafe-eval'"), `${name} must not contain unsafe-eval`);
  }
});

test("buildCsp: production does not add unsafe-eval", () => {
  const csp = buildCsp({ isDev: false, supabaseUrl: "https://abc.supabase.co" });
  assert.ok(!csp.includes("'unsafe-eval'"));
});

test("buildCsp: the hardening directives are always present", () => {
  const csp = buildCsp();
  assert.equal(directive(csp, "default-src"), "default-src 'self'");
  assert.equal(directive(csp, "object-src"), "object-src 'none'");
  assert.equal(directive(csp, "base-uri"), "base-uri 'self'");
  assert.equal(directive(csp, "form-action"), "form-action 'self'");
  assert.equal(directive(csp, "frame-ancestors"), "frame-ancestors 'none'");
  assert.equal(directive(csp, "style-src"), "style-src 'self' 'unsafe-inline'");
});
