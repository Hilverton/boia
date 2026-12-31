// Regras puras do armazenamento de objetos (Cloudflare R2): buckets lógicos, limites de upload,
// validação de chaves e endpoint. Sem I/O e sem imports, para que next.config.ts, csp e os scripts
// .mjs carreguem este arquivo direto.
//
// Só TypeScript apagável (sem enum, namespace ou parameter properties): o Node carrega este
// arquivo por type stripping.

/** Buckets lógicos. Cada um vira o prefixo `<bucket>/` das chaves no bucket R2 do ambiente. */
export const LOGICAL_BUCKETS = ["generations", "elements", "skills", "uploads", "avatars"] as const;

export type LogicalBucket = (typeof LOGICAL_BUCKETS)[number];

export interface BucketRule {
  /** Maior objeto aceito, em bytes (inclusive). */
  fileSizeLimit: number;
  /** MIME types aceitos, sem parâmetros e em minúsculas. */
  allowedMimeTypes: readonly string[];
}

const MIB = 1024 * 1024;
const IMAGE_MIMES = ["image/png", "image/jpeg", "image/webp"] as const;

/**
 * Limites que o Supabase Storage aplicava por bucket. Fontes em supabase/migrations:
 * 0001 (generations, elements, avatars), 0007 (skills), 0012 (acrescenta audio/mpeg em generations)
 * e 0013 (uploads). O R2 não tem limite por bucket: o módulo de storage aplica estes antes de cada
 * gravação. Se uma migration futura mudar um limite, mude aqui também.
 */
export const BUCKET_RULES: Readonly<Record<LogicalBucket, BucketRule>> = {
  generations: {
    fileSizeLimit: 50 * MIB,
    allowedMimeTypes: [...IMAGE_MIMES, "image/gif", "video/mp4", "video/webm", "audio/mpeg"],
  },
  elements: { fileSizeLimit: 10 * MIB, allowedMimeTypes: [...IMAGE_MIMES] },
  skills: { fileSizeLimit: 10 * MIB, allowedMimeTypes: [...IMAGE_MIMES] },
  uploads: {
    fileSizeLimit: 50 * MIB,
    allowedMimeTypes: [...IMAGE_MIMES, "video/mp4", "video/webm", "audio/mpeg"],
  },
  avatars: { fileSizeLimit: 5 * MIB, allowedMimeTypes: [...IMAGE_MIMES] },
};

/** Teto do SigV4 para URLs assinadas: 7 dias. */
export const MAX_SIGNED_URL_TTL_S = 604800;

/** Limite de chave do S3/R2, em bytes UTF-8. */
const MAX_KEY_BYTES = 1024;

const ACCOUNT_ID_RE = /^[0-9a-f]{32}$/i;
const BUCKET_NAME_RE = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

/** Narrows a string to a logical bucket, or throws: an unknown bucket is a programming error. */
export function assertLogicalBucket(value: string): LogicalBucket {
  if ((LOGICAL_BUCKETS as readonly string[]).includes(value)) return value as LogicalBucket;
  throw new Error("unknown storage bucket");
}

/**
 * Why `path` cannot be an object path inside a logical bucket, or null when it can. Refused:
 * empty paths, a leading `/`, empty segments (`a//b`, a trailing `/`), `.` and `..` segments,
 * backslashes, control characters and keys longer than 1024 bytes. The message never echoes the
 * path itself.
 */
export function objectPathError(path: unknown): string | null {
  if (typeof path !== "string" || path.length === 0) return "object path is empty";
  if (path.startsWith("/")) return "object path starts with /";
  for (let index = 0; index < path.length; index += 1) {
    const code = path.charCodeAt(index);
    if (code === 0x5c || code < 0x20 || code === 0x7f) {
      return "object path has a forbidden character";
    }
  }
  if (new TextEncoder().encode(path).byteLength > MAX_KEY_BYTES) return "object path is too long";
  for (const segment of path.split("/")) {
    if (segment.length === 0) return "object path has an empty segment";
    if (segment === "." || segment === "..") return "object path has a dot segment";
  }
  return null;
}

/** The R2 key of an object: `<logical bucket>/<path>`. The path must already be valid. */
export function objectKey(bucket: LogicalBucket, path: string): string {
  return `${bucket}/${path}`;
}

export interface UploadRefusal {
  statusCode: number;
  message: string;
}

/** The MIME type without parameters, lowercased; null when there is none. */
export function normalizeMime(contentType: string | undefined): string | null {
  if (typeof contentType !== "string") return null;
  const mime = contentType.split(";")[0].trim().toLowerCase();
  return mime.length > 0 ? mime : null;
}

/**
 * The refusal that the bucket's size limit gives to an object of `size` bytes: 400 when it is not a
 * size, 413 above the limit, null when it fits. Shared by the upload path and the signed PUT.
 */
export function sizeRefusal(bucket: LogicalBucket, size: number): UploadRefusal | null {
  const rule = BUCKET_RULES[assertLogicalBucket(bucket)];
  if (!Number.isSafeInteger(size) || size < 0) return { statusCode: 400, message: "invalid object size" };
  if (size > rule.fileSizeLimit) {
    return { statusCode: 413, message: "The object exceeded the maximum allowed size" };
  }
  return null;
}

/**
 * The refusal (413 for size, 415 for MIME) that the bucket's limits give to an upload, or null
 * when the upload may proceed. Messages follow the ones Supabase Storage returned.
 */
export function uploadRefusal(
  bucket: LogicalBucket,
  size: number,
  contentType: string | undefined,
): UploadRefusal | null {
  const sized = sizeRefusal(bucket, size);
  if (sized) return sized;
  const rule = BUCKET_RULES[assertLogicalBucket(bucket)];
  const mime = normalizeMime(contentType);
  if (mime === null || !rule.allowedMimeTypes.includes(mime)) {
    return { statusCode: 415, message: `mime type ${mime ?? "(missing)"} is not supported` };
  }
  return null;
}

/** Jurisdições com endpoint próprio. Um bucket criado numa delas só responde nesse endpoint. */
const JURISDICTIONS: readonly string[] = ["eu", "us", "fedramp"];

/**
 * The R2 S3 endpoint of a Cloudflare account, `https://<account>.r2.cloudflarestorage.com`, or
 * `https://<account>.<jurisdiction>.r2.cloudflarestorage.com` for buckets in a jurisdiction.
 * Null when the id is not 32 hex characters or the jurisdiction is unknown; empty or missing means
 * no jurisdiction. The check keeps arbitrary text out of the CSP.
 */
export function r2Endpoint(accountId: string | undefined, jurisdiction?: string): string | null {
  if (!accountId || !ACCOUNT_ID_RE.test(accountId)) return null;
  const zone = (jurisdiction ?? "").trim().toLowerCase();
  if (zone !== "" && !JURISDICTIONS.includes(zone)) return null;
  const label = zone === "" ? "" : `${zone}.`;
  return `https://${accountId.toLowerCase()}.${label}r2.cloudflarestorage.com`;
}

/** The R2 bucket name when it follows R2's naming rules, otherwise null. */
export function r2BucketName(raw: string | undefined): string | null {
  if (!raw || !BUCKET_NAME_RE.test(raw)) return null;
  return raw;
}
