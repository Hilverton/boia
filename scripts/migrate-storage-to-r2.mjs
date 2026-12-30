// Cópia dos objetos do Supabase Storage (generations, elements, skills, uploads, avatars) para o
// bucket R2 do ambiente. Preserva o content-type. Re-executável: o que já está no R2 com o mesmo
// tamanho é pulado.
//
// Usage (lê .env.local pelo npm script):
//   npm run migrate:r2            simulação: lista e compara com o R2, sem gravar nada
//   npm run migrate:r2 -- --apply grava no R2 o que falta
//
// Garantias: a origem (Supabase) só é lida (list e download); nada é apagado nem alterado lá. No R2,
// a gravação é só de criação (If-None-Match): um objeto de outro tamanho no mesmo caminho é conflito,
// nunca sobrescrito. Qualquer conflito, recusa ou falha sai com código diferente de zero.
//
// As chaves do Supabase e do R2 são lidas do ambiente e nunca impressas.
import { createClient } from "@supabase/supabase-js";

import {
  createObjectStore,
  createR2Client,
  statObject,
} from "../src/lib/object-storage-core.ts";
import { r2BucketName } from "../src/lib/object-storage-rules.ts";
import {
  MIGRATED_BUCKETS,
  collectSourceObjects,
  emptyTally,
  exitCodeFor,
  formatTally,
  parseMigrateArgs,
  planCopy,
} from "../src/lib/storage-migration.ts";

const PREFIX = "[migrate:r2]";

/** An error whose message is already written for the operator (Portuguese). */
class OperatorError extends Error {}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new OperatorError(
      `variável ${name} ausente. Defina-a em .env.local e rode pelo npm run migrate:r2.`,
    );
  }
  return value;
}

/** Copies one object from Supabase to R2. Returns the failure reason, or null when it is written. */
async function copyOne(supabase, store, source) {
  const { data: blob, error: downloadError } = await supabase.storage
    .from(source.bucket)
    .download(source.path);
  if (downloadError || !blob) return "download no Supabase falhou";

  const bytes = new Uint8Array(await blob.arrayBuffer());
  // The listing's size is what the decision was made on: a different body is not copied.
  if (bytes.byteLength !== source.size) return "tamanho baixado difere do listado";

  const { error } = await store.from(source.bucket).upload(source.path, bytes, {
    contentType: source.contentType,
    upsert: false,
  });
  if (error) {
    return error.statusCode === 409
      ? "apareceu no R2 durante a cópia; não sobrescrito"
      : `upload para o R2 falhou (${error.statusCode})`;
  }
  return null;
}

async function main() {
  let options;
  try {
    options = parseMigrateArgs(process.argv.slice(2));
  } catch (error) {
    throw new OperatorError(error.message);
  }

  const supabase = createClient(
    requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
    requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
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
  const store = createObjectStore({ client, bucketName });

  console.log(
    options.apply
      ? `${PREFIX} --apply: os objetos ausentes no R2 serão copiados.`
      : `${PREFIX} simulação: nada será gravado no R2. Rode com --apply para copiar.`,
  );

  const tallies = [];
  for (const bucket of MIGRATED_BUCKETS) {
    const tally = emptyTally(bucket);
    tallies.push(tally);

    // Listing failures stop the run: a partial listing would look like a complete migration.
    const sources = await collectSourceObjects(bucket, (folder, page) =>
      supabase.storage.from(bucket).list(folder, {
        ...page,
        sortBy: { column: "name", order: "asc" },
      }),
    );

    for (const source of sources) {
      let target;
      try {
        target = await statObject(client, bucketName, bucket, source.path);
      } catch (error) {
        tally.failed += 1;
        console.error(`${PREFIX} falha ao consultar ${bucket}/${source.path}: ${error.message}`);
        continue;
      }

      const decision = planCopy(source, target);
      if (decision.action === "skip") {
        tally.skipped += 1;
      } else if (decision.action === "conflict") {
        tally.conflicts += 1;
        console.error(`${PREFIX} conflito ${bucket}/${source.path}: ${decision.reason}`);
      } else if (decision.action === "refuse") {
        tally.refused += 1;
        console.error(`${PREFIX} recusado ${bucket}/${source.path}: ${decision.reason}`);
      } else if (!options.apply) {
        tally.planned += 1;
      } else {
        const failure = await copyOne(supabase, store, source);
        if (failure === null) {
          tally.copied += 1;
        } else {
          tally.failed += 1;
          console.error(`${PREFIX} falha ${bucket}/${source.path}: ${failure}`);
        }
      }
    }
  }

  for (const tally of tallies) console.log(`${PREFIX} ${formatTally(tally)}`);
  const code = exitCodeFor(tallies);
  if (code !== 0) {
    console.error(`${PREFIX} há objetos que não foram copiados (conflitos, recusas ou falhas).`);
  }
  process.exitCode = code;
}

main().catch((error) => {
  const message =
    error instanceof OperatorError ? error.message : `erro inesperado: ${error?.message ?? error}`;
  console.error(`${PREFIX} ${message}`);
  process.exitCode = 1;
});
