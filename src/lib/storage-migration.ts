// Lógica pura da cópia do Supabase Storage para o R2 (scripts/migrate-storage-to-r2.mjs).
// Sem I/O: a listagem, o HEAD no R2, o download e o upload ficam no script. Aqui ficam as
// decisões (copiar, pular, recusar, conflito), a varredura paginada das pastas e o resumo.
//
// Só TypeScript apagável (sem enum, namespace ou parameter properties): o script .mjs carrega
// este arquivo direto pelo type stripping do Node.

import { LOGICAL_BUCKETS, uploadRefusal, type LogicalBucket } from "./object-storage-rules.ts";

/** Every bucket the migration copies, avatars included (its objects are copied, never served publicly). */
export const MIGRATED_BUCKETS: readonly LogicalBucket[] = LOGICAL_BUCKETS;

/** Page size of the Supabase listing. The walk advances by what the server returns, not by this. */
export const LIST_PAGE_SIZE = 100;

/** One row of `supabase.storage.from(bucket).list(folder)`: folders have a null `id`. */
export interface SupabaseListEntry {
  name: string;
  id: string | null;
  metadata?: { size?: unknown; mimetype?: unknown } | null;
}

export interface ListPageOptions {
  limit: number;
  offset: number;
}

/** The listing the walk uses. The script passes the Supabase call; tests pass a fake tree. */
export type ListFolder = (
  folder: string,
  page: ListPageOptions,
) => Promise<{ data: SupabaseListEntry[] | null; error: unknown }>;

/** A file to copy, with the metadata the copy needs. `size` is NaN when Supabase did not report it. */
export interface SourceObject {
  bucket: LogicalBucket;
  /** Path inside the bucket, identical in R2 under the `<bucket>/` prefix. */
  path: string;
  size: number;
  /** The stored MIME type, copied as the R2 content type. */
  contentType: string | undefined;
}

/**
 * Every file of one Supabase bucket, descending into folders. Pages are read until an empty one,
 * and the offset advances by what each page returned, so a server cap on the page size cannot
 * hide objects. Any listing error throws: a partial walk would make the migration look complete.
 */
export async function collectSourceObjects(
  bucket: LogicalBucket,
  list: ListFolder,
  pageSize: number = LIST_PAGE_SIZE,
): Promise<SourceObject[]> {
  const objects: SourceObject[] = [];
  const folders: string[] = [""];

  while (folders.length > 0) {
    const folder = folders.pop() as string;
    let offset = 0;
    for (;;) {
      const { data, error } = await list(folder, { limit: pageSize, offset });
      if (error || !data) {
        throw new Error(`falha ao listar ${bucket}/${folder || "(raiz)"} no Supabase`);
      }
      if (data.length === 0) break;
      offset += data.length;

      for (const entry of data) {
        const path = folder ? `${folder}/${entry.name}` : entry.name;
        if (!entry.id) {
          folders.push(path);
          continue;
        }
        // A missing size stays NaN: Number(null) would read as 0 and copy an unknown object as empty.
        const rawSize = entry.metadata?.size;
        const mimetype = entry.metadata?.mimetype;
        objects.push({
          bucket,
          path,
          size: typeof rawSize === "number" && Number.isFinite(rawSize) ? rawSize : Number.NaN,
          contentType: typeof mimetype === "string" && mimetype.length > 0 ? mimetype : undefined,
        });
      }
    }
  }

  return objects;
}

export type CopyDecision =
  | { action: "copy" }
  | { action: "skip"; reason: string }
  | { action: "conflict"; reason: string }
  | { action: "refuse"; reason: string };

/**
 * What to do with one source object, given what R2 already holds under the same key (`target`,
 * or null when nothing is there). The bucket's limits come first: an object the app would refuse
 * is never copied. An object of another size is a conflict and is never overwritten.
 */
export function planCopy(source: SourceObject, target: { size: number } | null): CopyDecision {
  if (!Number.isFinite(source.size) || source.size < 0) {
    return { action: "refuse", reason: "tamanho desconhecido no Supabase" };
  }
  const refusal = uploadRefusal(source.bucket, source.size, source.contentType);
  if (refusal) return { action: "refuse", reason: refusal.message };
  if (target === null) return { action: "copy" };
  if (target.size === source.size) return { action: "skip", reason: "já existe com o mesmo tamanho" };
  return {
    action: "conflict",
    reason: "já existe no R2 com outro tamanho; não é sobrescrito",
  };
}

export interface BucketTally {
  bucket: LogicalBucket;
  /** Simulation: objects that --apply would copy. */
  planned: number;
  /** --apply: objects written to R2. */
  copied: number;
  skipped: number;
  conflicts: number;
  refused: number;
  failed: number;
}

export function emptyTally(bucket: LogicalBucket): BucketTally {
  return { bucket, planned: 0, copied: 0, skipped: 0, conflicts: 0, refused: 0, failed: 0 };
}

/** Non-zero when any object could not be copied, conflicted or was refused. */
export function exitCodeFor(tallies: readonly BucketTally[]): number {
  const problems = tallies.reduce((sum, tally) => sum + tally.conflicts + tally.refused + tally.failed, 0);
  return problems > 0 ? 1 : 0;
}

/** One line for the operator, in Portuguese. */
export function formatTally(tally: BucketTally): string {
  return (
    `${tally.bucket}: ${tally.planned} a copiar, ${tally.copied} copiados, ${tally.skipped} já no R2, ` +
    `${tally.conflicts} conflitos, ${tally.refused} recusados pelos limites, ${tally.failed} falhas`
  );
}

/**
 * The options of the script. Only `--apply` is accepted; without it the run simulates and writes
 * nothing. Unknown arguments are refused rather than ignored.
 */
export function parseMigrateArgs(argv: readonly string[]): { apply: boolean } {
  let apply = false;
  for (const arg of argv) {
    if (arg === "--apply") {
      apply = true;
    } else {
      throw new Error("argumento desconhecido: use --apply para gravar, ou nenhum argumento para simular");
    }
  }
  return { apply };
}
