type Bucket = { start: number; count: number; windowMs: number };

type RateLimitArgs = {
  key: string;
  limit: number;
  windowMs: number;
  now?: () => number;
};

export type RateLimitResult = { ok: true } | { ok: false; retryAfterS: number };

// Symbol.for keeps a single store across HMR module reloads in the same process.
const BUCKETS: unique symbol = Symbol.for("boia.rate-limit.buckets");

function buckets(): Map<string, Bucket> {
  const target = globalThis as typeof globalThis & { [BUCKETS]?: Map<string, Bucket> };
  const existing = target[BUCKETS];
  if (existing) return existing;
  const created = new Map<string, Bucket>();
  target[BUCKETS] = created;
  return created;
}

// Limitation: counters live in this instance's memory and are not shared across serverless instances.
// A request routed to another instance starts with a fresh budget until a shared store is introduced.
export function rateLimit({
  key,
  limit,
  windowMs,
  now = Date.now,
}: RateLimitArgs): RateLimitResult {
  const at = now();
  const store = buckets();

  // Opportunistic prune: expired buckets go away on use, so no timer is left running.
  for (const [bucketKey, bucket] of store) {
    if (at - bucket.start >= bucket.windowMs) store.delete(bucketKey);
  }

  const bucket = store.get(key);
  if (!bucket || at - bucket.start >= windowMs) {
    store.set(key, { start: at, count: 1, windowMs });
    return { ok: true };
  }
  if (bucket.count >= limit) {
    return { ok: false, retryAfterS: Math.ceil((bucket.start + windowMs - at) / 1000) };
  }
  bucket.count += 1;
  return { ok: true };
}
