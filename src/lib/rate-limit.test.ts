import assert from "node:assert/strict";
import test from "node:test";

import { rateLimit } from "./rate-limit.ts";

const LIMIT = 12;
const WINDOW_MS = 60_000;

test("rateLimit: every call under the limit is allowed", () => {
  for (let call = 1; call <= LIMIT; call += 1) {
    assert.deepEqual(
      rateLimit({ key: "under-limit", limit: LIMIT, windowMs: WINDOW_MS, now: () => 0 }),
      { ok: true },
    );
  }
});

test("rateLimit: the 13th call is blocked with the seconds left in the window", () => {
  const atZero = { key: "over-limit", limit: LIMIT, windowMs: WINDOW_MS, now: () => 0 };
  for (let call = 0; call < LIMIT; call += 1) {
    assert.deepEqual(rateLimit(atZero), { ok: true });
  }
  assert.deepEqual(rateLimit(atZero), { ok: false, retryAfterS: 60 });
  assert.deepEqual(
    rateLimit({ ...atZero, now: () => 30_000 }),
    { ok: false, retryAfterS: 30 },
  );
});

test("rateLimit: a new window resets the budget", () => {
  const args = { key: "window-reset", limit: 1, windowMs: WINDOW_MS };
  assert.deepEqual(rateLimit({ ...args, now: () => 0 }), { ok: true });
  assert.deepEqual(rateLimit({ ...args, now: () => 1_000 }), { ok: false, retryAfterS: 59 });
  assert.deepEqual(rateLimit({ ...args, now: () => WINDOW_MS }), { ok: true });
  assert.deepEqual(
    rateLimit({ ...args, now: () => WINDOW_MS }),
    { ok: false, retryAfterS: 60 },
  );
});

test("rateLimit: each key has its own independent budget", () => {
  const args = { limit: 1, windowMs: WINDOW_MS, now: () => 5_000 };
  assert.deepEqual(rateLimit({ ...args, key: "user-a" }), { ok: true });
  assert.deepEqual(rateLimit({ ...args, key: "user-b" }), { ok: true });
  assert.deepEqual(rateLimit({ ...args, key: "user-a" }), { ok: false, retryAfterS: 60 });
  assert.deepEqual(rateLimit({ ...args, key: "user-b" }), { ok: false, retryAfterS: 60 });
});

test("rateLimit: a short-window call does not prune another key's live long-window bucket", () => {
  assert.deepEqual(
    rateLimit({ key: "prune-a", limit: 1, windowMs: 60_000, now: () => 0 }),
    { ok: true },
  );
  assert.deepEqual(
    rateLimit({ key: "prune-b", limit: 1, windowMs: 1_000, now: () => 5_000 }),
    { ok: true },
  );
  // prune-a is still inside its own 60 s window, so it stays blocked.
  assert.deepEqual(
    rateLimit({ key: "prune-a", limit: 1, windowMs: 60_000, now: () => 6_000 }),
    { ok: false, retryAfterS: 54 },
  );
  // Past its own window the bucket is pruned and the budget resets.
  assert.deepEqual(
    rateLimit({ key: "prune-b", limit: 1, windowMs: 1_000, now: () => 61_000 }),
    { ok: true },
  );
  assert.deepEqual(
    rateLimit({ key: "prune-a", limit: 1, windowMs: 60_000, now: () => 61_000 }),
    { ok: true },
  );
});

test("rateLimit: the bucket store survives a module reload", async () => {
  // A cache-busted import is a fresh module instance, the way an HMR reload is.
  // The store lives on globalThis, so the budget spent by the first instance
  // still blocks the second one. The specifier is held in a variable so the
  // bundler and the type checker do not try to resolve the query string.
  const specifier = (tag: string) => `./rate-limit.ts?reload=${tag}`;
  const first = (await import(specifier("1"))) as typeof import("./rate-limit.ts");
  assert.deepEqual(
    first.rateLimit({ key: "hmr", limit: 1, windowMs: 60_000, now: () => 0 }),
    { ok: true },
  );
  const second = (await import(specifier("2"))) as typeof import("./rate-limit.ts");
  assert.deepEqual(
    second.rateLimit({ key: "hmr", limit: 1, windowMs: 60_000, now: () => 0 }),
    { ok: false, retryAfterS: 60 },
  );
});
