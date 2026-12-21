// Pure decision logic for the Storage orphan cleanup (F6). No network and no
// Supabase imports here: scripts/cleanup-orphans.mjs lists the objects, loads the
// referenced paths from the database and only then calls these functions.
//
// Erasable TypeScript only (no enums, namespaces or parameter properties), because
// the .mjs script loads this file directly through Node's type stripping.

/** An object is an orphan only when strictly older than this (protects uploads in flight). */
export const MIN_AGE_HOURS = 24;

/** Private buckets whose unreferenced objects this cleanup may remove. */
export const KNOWN_BUCKETS = ["generations", "elements", "skills", "uploads"] as const;

/** Largest number of paths passed to one `storage.remove()` call. */
export const DELETE_BATCH_SIZE = 100;

const MS_PER_HOUR = 3_600_000;

const MIN_AGE_MESSAGE = "--min-age-hours exige um número inteiro maior ou igual a 1 (ex.: --min-age-hours 48)";

export interface StoredObject {
  bucket: string;
  /** Path inside the bucket, e.g. `<user_id>/<generation_id>.png`. */
  path: string;
  /** The object's `created_at`. An invalid date means unknown age, which is never an orphan. */
  createdAt: Date;
}

export interface Orphan {
  bucket: string;
  path: string;
  ageHours: number;
}

export interface FindOrphansInput {
  objects: readonly StoredObject[];
  /** Paths referenced by database rows, keyed by bucket. A bucket without an entry has no references. */
  referenced: ReadonlyMap<string, ReadonlySet<string>>;
  now: Date;
  minAgeHours: number;
}

export interface DeletionBatch {
  bucket: string;
  paths: string[];
}

export interface CliOptions {
  apply: boolean;
  minAgeHours: number;
}

/** Returns the unreferenced objects that are strictly older than `minAgeHours`, in input order. */
export function findOrphans(input: FindOrphansInput): Orphan[] {
  assertValidMinAgeHours(input.minAgeHours);
  const nowMs = input.now.getTime();
  if (Number.isNaN(nowMs)) {
    throw new RangeError("now must be a valid date");
  }

  const orphans: Orphan[] = [];
  for (const object of input.objects) {
    // A reference in the same bucket protects the object; the same path in another bucket does not.
    if (input.referenced.get(object.bucket)?.has(object.path)) continue;

    const ageHours = (nowMs - object.createdAt.getTime()) / MS_PER_HOUR;
    // Written as a negated comparison on purpose: a negative age (clock behind) or NaN
    // (unknown date) fails `> minAgeHours` and is kept, never deleted.
    if (!(ageHours > input.minAgeHours)) continue;

    orphans.push({ bucket: object.bucket, path: object.path, ageHours });
  }
  return orphans;
}

/**
 * Every string nested in a JSON value, in document order. Storage paths kept inside JSON
 * (`generations.params.references[].path`) are found this way without depending on the exact
 * shape. A string that is not a path can only protect an object, never delete one.
 */
export function collectJsonStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap((item) => collectJsonStrings(item));
  if (value !== null && typeof value === "object") {
    return Object.values(value).flatMap((item) => collectJsonStrings(item));
  }
  return [];
}

/**
 * Turns orphans into removal batches. Without `apply` it returns no batch at all, so a
 * dry run cannot reach `storage.remove()`. Batches are grouped per bucket and capped at
 * DELETE_BATCH_SIZE paths each.
 */
export function planDeletion(orphans: readonly Orphan[], options: { apply: boolean }): DeletionBatch[] {
  if (!options.apply) return [];

  const batches: DeletionBatch[] = [];
  const openBatchByBucket = new Map<string, DeletionBatch>();
  for (const orphan of orphans) {
    let batch = openBatchByBucket.get(orphan.bucket);
    if (!batch || batch.paths.length >= DELETE_BATCH_SIZE) {
      batch = { bucket: orphan.bucket, paths: [] };
      batches.push(batch);
      openBatchByBucket.set(orphan.bucket, batch);
    }
    batch.paths.push(orphan.path);
  }
  return batches;
}

/** Parses the script's argv: `--apply`, `--min-age-hours <n>` or `--min-age-hours=<n>`. */
export function parseCliArgs(argv: readonly string[]): CliOptions {
  let apply = false;
  let minAgeHours = MIN_AGE_HOURS;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--apply") {
      apply = true;
    } else if (arg === "--min-age-hours") {
      index += 1;
      minAgeHours = parseMinAgeHours(argv[index]);
    } else if (arg.startsWith("--min-age-hours=")) {
      minAgeHours = parseMinAgeHours(arg.slice("--min-age-hours=".length));
    } else {
      throw new Error(`argumento desconhecido: ${arg}`);
    }
  }

  return { apply, minAgeHours };
}

function parseMinAgeHours(raw: string | undefined): number {
  if (raw === undefined || !/^\d+$/.test(raw)) {
    throw new Error(MIN_AGE_MESSAGE);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(MIN_AGE_MESSAGE);
  }
  return value;
}

function assertValidMinAgeHours(minAgeHours: number): void {
  if (!Number.isInteger(minAgeHours) || minAgeHours < 1) {
    throw new RangeError("minAgeHours must be an integer of at least 1");
  }
}
