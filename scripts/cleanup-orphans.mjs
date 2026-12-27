// Storage orphan cleanup (F6). Lists the objects of the `generations`, `elements`,
// `skills` and `uploads` buckets in Cloudflare R2 that no database row references, and removes
// them only with `--apply`. The database (Supabase Postgres) is still the source of references.
//
// Default is a dry run. An object counts as an orphan only when it is strictly older
// than the minimum age (24 h, or --min-age-hours <n>), so uploads in flight are kept.
// The age is the object's LastModified: objects are written once and never replaced.
//
// Usage (reads .env.local through the npm script):
//   npm run cleanup:orphans
//   npm run cleanup:orphans -- --min-age-hours 48
//   npm run cleanup:orphans -- --apply
//
// The service role key bypasses RLS, and the R2 key reaches every object of the bucket, so this
// runs only from an operator machine. Keys are read from the environment and never printed.
import { createClient } from "@supabase/supabase-js";

import {
  createObjectStore,
  createR2Client,
  listObjectsUnder,
} from "../src/lib/object-storage-core.ts";
import { r2BucketName } from "../src/lib/object-storage-rules.ts";
import {
  KNOWN_BUCKETS,
  collectJsonStrings,
  findOrphans,
  parseCliArgs,
  planDeletion,
} from "../src/lib/storage-orphans.ts";

const PREFIX = "[cleanup:orphans]";
const BUCKETS = KNOWN_BUCKETS;
const ROW_PAGE_SIZE = 1000;

/** An error whose message is already written for the operator (Portuguese). */
class OperatorError extends Error {}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new OperatorError(
      `variável ${name} ausente. Defina-a em .env.local e rode pelo npm run cleanup:orphans.`,
    );
  }
  return value;
}

/** The R2 client, its bucket and the store over it. Credentials are read here and never printed. */
function openR2() {
  const bucketName = r2BucketName(requireEnv("R2_BUCKET"));
  if (!bucketName) {
    throw new OperatorError("variável R2_BUCKET inválida: use o nome do bucket R2 do ambiente.");
  }
  const client = createR2Client({
    accountId: requireEnv("R2_ACCOUNT_ID"),
    jurisdiction: process.env.R2_JURISDICTION,
    accessKeyId: requireEnv("R2_ACCESS_KEY_ID"),
    secretAccessKey: requireEnv("R2_SECRET_ACCESS_KEY"),
  });
  return { client, bucketName, store: createObjectStore({ client, bucketName }) };
}

/** Lists every object of a logical bucket in R2, following every page. */
async function listBucket(r2, bucket) {
  let stored;
  try {
    stored = await listObjectsUnder(r2.client, r2.bucketName, bucket);
  } catch (error) {
    throw new OperatorError(`falha ao listar ${bucket} no R2: ${error.message}`);
  }
  return stored.map((object) => ({
    bucket,
    path: object.path,
    // A missing LastModified becomes an invalid date, which findOrphans never treats as old.
    createdAt: object.lastModified ?? new Date(Number.NaN),
  }));
}

function addPath(set, path) {
  if (typeof path === "string" && path.length > 0) {
    set.add(path);
  }
}

/**
 * Visits every row of a table with keyset pagination (id > last seen id), so a row deleted
 * while the scan runs cannot shift later rows into an already-read page and hide a reference.
 * Advances by the last id actually returned, so a server-side row cap cannot skip references.
 * Any read error aborts. Callers must select `id`.
 */
async function forEachRow(supabase, table, columns, visit) {
  let lastId = null;
  for (;;) {
    let query = supabase
      .from(table)
      .select(columns)
      .order("id", { ascending: true })
      .limit(ROW_PAGE_SIZE);
    if (lastId !== null) query = query.gt("id", lastId);
    const { data, error } = await query;
    if (error) {
      throw new OperatorError(`falha ao ler ${table}: ${error.message}`);
    }
    if (data.length === 0) return;
    for (const row of data) visit(row);
    lastId = data[data.length - 1].id;
  }
}

/**
 * Every path the database points at, keyed by bucket. A partial read would make live
 * objects look like orphans, so any failure here stops the run before anything is removed.
 */
async function loadReferenced(supabase) {
  const generations = new Set();
  const elements = new Set();
  const skills = new Set();
  const uploads = new Set();

  await forEachRow(supabase, "generations", "id, image_path, video_path, params", (row) => {
    addPath(generations, row.image_path);
    addPath(generations, row.video_path);
    // Reference images are kept in params.references[].path (src/lib/generations.ts). Their bucket
    // follows the path, so each string is added to both sets: it can only keep more objects.
    for (const value of collectJsonStrings(row.params)) {
      addPath(generations, value);
      addPath(elements, value);
    }
  });
  // projects.cover_path is signed against the generations bucket (src/lib/generations.ts).
  await forEachRow(supabase, "projects", "id, cover_path", (row) => {
    addPath(generations, row.cover_path);
  });
  await forEachRow(supabase, "element_images", "id, storage_path, thumb_path", (row) => {
    addPath(elements, row.storage_path);
    addPath(elements, row.thumb_path);
  });
  // skills.cover_path and skill_materials.storage_path are signed against the
  // private `skills` bucket (src/lib/skills.ts).
  await forEachRow(supabase, "skills", "id, cover_path", (row) => {
    addPath(skills, row.cover_path);
  });
  await forEachRow(supabase, "skill_materials", "id, storage_path", (row) => {
    addPath(skills, row.storage_path);
  });
  // Uploads salvos no modal Uploads vivem no bucket `uploads` (src/lib/uploads.ts).
  await forEachRow(supabase, "uploads", "id, storage_path", (row) => {
    addPath(uploads, row.storage_path);
  });

  return new Map([
    ["generations", generations],
    ["elements", elements],
    ["skills", skills],
    ["uploads", uploads],
  ]);
}

async function main() {
  let options;
  try {
    options = parseCliArgs(process.argv.slice(2));
  } catch (error) {
    throw new OperatorError(error.message);
  }

  const url = requireEnv("NEXT_PUBLIC_SUPABASE_URL");
  const serviceRoleKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const supabase = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const r2 = openR2();

  // Objects are listed before references are read. An object uploaded after the listing
  // is not considered at all, and a reference added after the read protects its object.
  const objects = [];
  for (const bucket of BUCKETS) {
    objects.push(...(await listBucket(r2, bucket)));
  }
  const referenced = await loadReferenced(supabase);

  const orphans = findOrphans({
    objects,
    referenced,
    now: new Date(),
    minAgeHours: options.minAgeHours,
  });

  for (const orphan of orphans) {
    console.log(`${orphan.bucket}/${orphan.path} (${Math.floor(orphan.ageHours)} h)`);
  }
  for (const bucket of BUCKETS) {
    const count = orphans.filter((orphan) => orphan.bucket === bucket).length;
    console.log(`${count} órfãos em ${bucket}`);
  }

  if (!options.apply) {
    console.log("Dry-run: nada foi apagado. Rode com --apply para remover os órfãos listados.");
    return;
  }

  const batches = planDeletion(orphans, { apply: true });
  const removed = new Map(BUCKETS.map((bucket) => [bucket, 0]));
  for (const batch of batches) {
    const { data, error } = await r2.store.from(batch.bucket).remove(batch.paths);
    if (error) {
      throw new OperatorError(
        `falha ao remover lote de ${batch.paths.length} objeto(s) em ${batch.bucket}: ${error.message}. ` +
          "Rode de novo: a nova listagem pega só o que sobrou.",
      );
    }
    removed.set(batch.bucket, removed.get(batch.bucket) + (data?.length ?? 0));
  }
  for (const bucket of BUCKETS) {
    console.log(`${removed.get(bucket)} removidos de ${bucket}`);
  }
}

main().catch((error) => {
  const message =
    error instanceof OperatorError ? error.message : `erro inesperado: ${error?.message ?? error}`;
  console.error(`${PREFIX} ${message}`);
  process.exitCode = 1;
});
