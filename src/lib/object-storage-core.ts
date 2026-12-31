// Armazenamento de objetos sobre a API S3 do Cloudflare R2. Este é o núcleo testável: não importa
// "server-only" e recebe o cliente por parâmetro. O ponto de entrada da aplicação é
// src/lib/object-storage.ts (server-only), que monta o cliente a partir do ambiente.
//
// Mesma forma de retorno do Supabase Storage ({ data, error }) para que os chamadores mudem pouco.
// Só TypeScript apagável: os scripts .mjs importam este arquivo direto.

import {
  CopyObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import {
  MAX_SIGNED_URL_TTL_S,
  objectKey,
  objectPathError,
  r2Endpoint,
  sizeRefusal,
  uploadRefusal,
  assertLogicalBucket,
  type LogicalBucket,
} from "./object-storage-rules.ts";

/** Erro no formato do Supabase Storage: uma mensagem e um código HTTP-like. */
export class StorageError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "StorageError";
    this.statusCode = statusCode;
  }
}

export interface R2Credentials {
  accountId: string;
  /** `R2_JURISDICTION` (eu, us, fedramp); vazio quando o bucket não tem jurisdição. */
  jurisdiction?: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/**
 * S3 client for R2: region `auto`, path-style, and checksums only when the operation requires
 * them (the SDK's default CRC32 headers are rejected by R2). `requestHandler` replaces the HTTP
 * transport; tests use it to capture the signed requests without any network.
 */
export function createR2Client(
  credentials: R2Credentials,
  requestHandler?: S3ClientConfig["requestHandler"],
): S3Client {
  const endpoint = r2Endpoint(credentials.accountId, credentials.jurisdiction);
  if (!endpoint) throw new Error("R2 account id or jurisdiction is not valid");
  return new S3Client({
    region: "auto",
    endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: credentials.accessKeyId,
      secretAccessKey: credentials.secretAccessKey,
    },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    requestHandler,
  });
}

/** R2's own header for a conditional CopyObject. The standard If-None-Match is not honored there. */
export const NO_OVERWRITE_COPY_HEADER = "cf-copy-destination-if-none-match";

/** Adds the no-overwrite condition to a copy request; throws when there is no header map to set it on. */
export function setNoOverwriteCopyHeader(request: unknown): void {
  const headers = (request as { headers?: Record<string, string> } | null | undefined)?.headers;
  if (!headers) throw new StorageError("copy request has no headers", 500);
  headers[NO_OVERWRITE_COPY_HEADER] = "*";
}

export interface StorageResult<T> {
  data: T | null;
  error: StorageError | null;
}

export interface UploadOptions {
  contentType?: string;
  /** Default false: the upload only creates the object and never replaces one. */
  upsert?: boolean;
}

export interface SignedUrlEntry {
  path: string | null;
  signedUrl: string;
  error: string | null;
}

export interface ListedEntry {
  name: string;
  /** The object key for a file; null for a folder, as in Supabase Storage. */
  id: string | null;
  created_at: string | null;
  updated_at: string | null;
  metadata: { size: number } | null;
}

export interface SignedUploadOptions {
  /** Exact length of the object in bytes. The signature covers it, so R2 refuses any other length. */
  sizeBytes: number;
  /** Seconds the link stays valid: an integer from 1 to 7 days. */
  expiresIn: number;
}

/** The Supabase-shaped methods of one logical bucket. */
export interface ObjectBucket {
  upload(path: string, body: Uint8Array, options?: UploadOptions): Promise<StorageResult<{ path: string }>>;
  remove(paths: string[]): Promise<StorageResult<{ name: string }[]>>;
  createSignedUrls(paths: string[], expiresIn: number): Promise<StorageResult<SignedUrlEntry[]>>;
  /**
   * Presigned PUT for one object of exactly `sizeBytes`. The signed headers include Content-Length
   * (the command carries it), so a body of another length does not match the signature.
   */
  createSignedUploadUrl(path: string, options: SignedUploadOptions): Promise<StorageResult<{ signedUrl: string }>>;
  download(path: string): Promise<StorageResult<Blob>>;
  /** Size from the object's metadata (HEAD), never its bytes. `data` is null when it is missing. */
  head(path: string): Promise<{ data: { size: number } | null; error: StorageError | null }>;
  /** `data` is false when the object is missing, and also when the lookup failed (see `error`). */
  exists(path: string): Promise<{ data: boolean; error: StorageError | null }>;
  copy(fromPath: string, toPath: string): Promise<StorageResult<{ path: string }>>;
  list(prefix: string, options?: { limit?: number; offset?: number }): Promise<StorageResult<ListedEntry[]>>;
}

export interface ObjectStore {
  from(bucket: LogicalBucket): ObjectBucket;
}

export interface StoreOptions {
  client: S3Client;
  /** The R2 bucket of the environment (R2_BUCKET). Logical buckets are key prefixes inside it. */
  bucketName: string;
  /** Signs a GET for `expiresIn` seconds. Defaults to the SDK presigner on `client`. */
  sign?: (command: GetObjectCommand, expiresIn: number) => Promise<string>;
}

/** S3 limit of keys per DeleteObjects request. */
const DELETE_BATCH_SIZE = 1000;
/** S3 limit of keys per ListObjectsV2 page. */
const LIST_PAGE_SIZE = 1000;
const DEFAULT_LIST_LIMIT = 100;
const NOT_FOUND_NAMES = new Set(["NotFound", "NoSuchKey"]);

/** Converts any SDK or transport error to a StorageError, keeping its HTTP status. */
export function toStorageError(error: unknown): StorageError {
  if (error instanceof StorageError) return error;
  const source = (error ?? {}) as {
    name?: unknown;
    message?: unknown;
    $metadata?: { httpStatusCode?: unknown };
  };
  const status = source.$metadata?.httpStatusCode;
  let statusCode = typeof status === "number" ? status : 500;
  if (typeof source.name === "string" && NOT_FOUND_NAMES.has(source.name)) statusCode = 404;
  const message =
    typeof source.message === "string" && source.message.length > 0
      ? source.message
      : "storage request failed";
  return new StorageError(message, statusCode);
}

/** A 412 from a conditional write means the key already exists: reported as 409, like Supabase. */
function writeError(error: unknown): StorageError {
  const storage = toStorageError(error);
  if (storage.statusCode === 412) return new StorageError("The resource already exists", 409);
  return storage;
}

function fail<T>(error: StorageError): StorageResult<T> {
  return { data: null, error };
}

/** The `x-amz-copy-source` value: the key with each segment URL-encoded. */
function copySource(bucketName: string, key: string): string {
  return `${bucketName}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

/**
 * Pages through a ListObjectsV2 call. A truncated page without a continuation token is an error,
 * so a listing can never silently stop early.
 */
async function* listPages(
  client: S3Client,
  input: { Bucket: string; Prefix: string; Delimiter?: string },
) {
  let token: string | undefined;
  do {
    const page = await client.send(
      new ListObjectsV2Command({ ...input, MaxKeys: LIST_PAGE_SIZE, ContinuationToken: token }),
    );
    if (page.IsTruncated && !page.NextContinuationToken) {
      throw new StorageError("truncated listing without a continuation token", 500);
    }
    yield page;
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
}

/**
 * Every object under one logical bucket, with its path inside that bucket, following pages to
 * the end. Used by the orphan cleanup and the migration checks.
 */
export interface StoredObjectInfo {
  path: string;
  size: number;
  lastModified: Date | null;
}

export async function listObjectsUnder(
  client: S3Client,
  bucketName: string,
  bucket: LogicalBucket,
): Promise<StoredObjectInfo[]> {
  const prefix = objectKey(assertLogicalBucket(bucket), "");
  const objects: StoredObjectInfo[] = [];
  for await (const page of listPages(client, { Bucket: bucketName, Prefix: prefix })) {
    for (const item of page.Contents ?? []) {
      if (!item.Key || !item.Key.startsWith(prefix)) continue;
      const path = item.Key.slice(prefix.length);
      if (path.length === 0) continue;
      objects.push({
        path,
        size: item.Size ?? 0,
        lastModified: item.LastModified ?? null,
      });
    }
  }
  return objects;
}

/**
 * The object's size, or null when it does not exist. Any other failure throws. Reads metadata
 * only (HEAD), never the bytes.
 */
export async function statObject(
  client: S3Client,
  bucketName: string,
  bucket: LogicalBucket,
  path: string,
): Promise<{ size: number } | null> {
  const pathError = objectPathError(path);
  if (pathError) throw new StorageError(pathError, 400);
  try {
    const head = await client.send(
      new HeadObjectCommand({ Bucket: bucketName, Key: objectKey(assertLogicalBucket(bucket), path) }),
    );
    return { size: head.ContentLength ?? -1 };
  } catch (error) {
    const storage = toStorageError(error);
    if (storage.statusCode === 404) return null;
    throw storage;
  }
}

/** Creates the store over one R2 bucket. Nothing here reads the environment. */
export function createObjectStore(options: StoreOptions): ObjectStore {
  const { client, bucketName } = options;
  const sign =
    options.sign ?? ((command: GetObjectCommand, expiresIn: number) => getSignedUrl(client, command, { expiresIn }));

  /** Existence check that reports failures in `error` and never throws. */
  async function existsAt(bucket: LogicalBucket, path: string): Promise<{ data: boolean; error: StorageError | null }> {
    try {
      return { data: (await statObject(client, bucketName, bucket, path)) !== null, error: null };
    } catch (error) {
      return { data: false, error: toStorageError(error) };
    }
  }

  function bucketFor(bucket: LogicalBucket): ObjectBucket {
    return {
      async upload(path, body, uploadOptions = {}) {
        const pathError = objectPathError(path);
        if (pathError) return fail(new StorageError(pathError, 400));
        const refusal = uploadRefusal(bucket, body.byteLength, uploadOptions.contentType);
        if (refusal) return fail(new StorageError(refusal.message, refusal.statusCode));
        try {
          await client.send(
            new PutObjectCommand({
              Bucket: bucketName,
              Key: objectKey(bucket, path),
              Body: body,
              ContentType: uploadOptions.contentType,
              // Without upsert, R2 answers 412 when the key already exists: the write only creates.
              IfNoneMatch: uploadOptions.upsert === true ? undefined : "*",
            }),
          );
          return { data: { path }, error: null };
        } catch (error) {
          return fail(writeError(error));
        }
      },

      async remove(paths) {
        for (const path of paths) {
          const pathError = objectPathError(path);
          // One bad path refuses the whole call before anything is deleted.
          if (pathError) return fail(new StorageError(pathError, 400));
        }
        const removed: { name: string }[] = [];
        for (let start = 0; start < paths.length; start += DELETE_BATCH_SIZE) {
          const batch = paths.slice(start, start + DELETE_BATCH_SIZE);
          try {
            const response = await client.send(
              new DeleteObjectsCommand({
                Bucket: bucketName,
                Delete: {
                  Objects: batch.map((path) => ({ Key: objectKey(bucket, path) })),
                  Quiet: true,
                },
              }),
            );
            if (response.Errors && response.Errors.length > 0) {
              // Keys are not echoed: they carry the owner's id.
              return {
                data: removed,
                error: new StorageError(`${response.Errors.length} object(s) could not be removed`, 500),
              };
            }
          } catch (error) {
            return { data: removed, error: toStorageError(error) };
          }
          removed.push(...batch.map((name) => ({ name })));
        }
        return { data: removed, error: null };
      },

      async createSignedUrls(paths, expiresIn) {
        if (!Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > MAX_SIGNED_URL_TTL_S) {
          return fail(new StorageError(`expiresIn must be an integer from 1 to ${MAX_SIGNED_URL_TTL_S}`, 400));
        }
        const data: SignedUrlEntry[] = [];
        for (const path of paths) {
          const pathError = objectPathError(path);
          if (pathError) {
            data.push({ path, signedUrl: "", error: pathError });
            continue;
          }
          try {
            const signedUrl = await sign(
              new GetObjectCommand({ Bucket: bucketName, Key: objectKey(bucket, path) }),
              expiresIn,
            );
            data.push({ path, signedUrl, error: null });
          } catch (error) {
            data.push({ path, signedUrl: "", error: toStorageError(error).message });
          }
        }
        return { data, error: null };
      },

      async createSignedUploadUrl(path, signOptions) {
        const pathError = objectPathError(path);
        if (pathError) return fail(new StorageError(pathError, 400));
        const { sizeBytes, expiresIn } = signOptions;
        const refusal = sizeRefusal(bucket, sizeBytes);
        if (refusal) return fail(new StorageError(refusal.message, refusal.statusCode));
        if (!Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > MAX_SIGNED_URL_TTL_S) {
          return fail(new StorageError(`expiresIn must be an integer from 1 to ${MAX_SIGNED_URL_TTL_S}`, 400));
        }
        try {
          // ContentLength on the command puts the header in SignedHeaders: the SDK signs every header
          // that is not on its unsignable list, and Content-Length is not on it.
          const signedUrl = await getSignedUrl(
            client,
            new PutObjectCommand({ Bucket: bucketName, Key: objectKey(bucket, path), ContentLength: sizeBytes }),
            { expiresIn },
          );
          return { data: { signedUrl }, error: null };
        } catch (error) {
          return fail(toStorageError(error));
        }
      },

      async head(path) {
        try {
          return { data: await statObject(client, bucketName, bucket, path), error: null };
        } catch (error) {
          return { data: null, error: toStorageError(error) };
        }
      },

      async download(path) {
        const pathError = objectPathError(path);
        if (pathError) return fail(new StorageError(pathError, 400));
        try {
          const response = await client.send(
            new GetObjectCommand({ Bucket: bucketName, Key: objectKey(bucket, path) }),
          );
          if (!response.Body) return fail(new StorageError("object has no body", 500));
          const bytes = await response.Body.transformToByteArray();
          const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], {
            type: response.ContentType ?? "application/octet-stream",
          });
          return { data: blob, error: null };
        } catch (error) {
          return fail(toStorageError(error));
        }
      },

      // Como no SDK do Supabase: `data: false` só quando o objeto não existe; qualquer outra falha
      // rejeita, para uma consulta quebrada nunca ser lida como arquivo ausente.
      async exists(path) {
        const result = await existsAt(bucket, path);
        if (result.error) throw result.error;
        return result;
      },

      async copy(fromPath, toPath) {
        for (const path of [fromPath, toPath]) {
          const pathError = objectPathError(path);
          if (pathError) return fail(new StorageError(pathError, 400));
        }
        // Checked first so the common case fails with 409 before any copy is attempted; the
        // header below makes the R2 side conditional as well.
        const target = await existsAt(bucket, toPath);
        if (target.error) return fail(target.error);
        if (target.data) return fail(new StorageError("The resource already exists", 409));

        const command = new CopyObjectCommand({
          Bucket: bucketName,
          CopySource: copySource(bucketName, objectKey(bucket, fromPath)),
          Key: objectKey(bucket, toPath),
        });
        command.middlewareStack.add(
          (next) => async (args) => {
            setNoOverwriteCopyHeader(args.request);
            return next(args);
          },
          { step: "build", name: "r2NoOverwriteCopy" },
        );
        try {
          await client.send(command);
          return { data: { path: toPath }, error: null };
        } catch (error) {
          return fail(writeError(error));
        }
      },

      async list(prefix, listOptions = {}) {
        if (prefix !== "") {
          const pathError = objectPathError(prefix);
          if (pathError) return fail(new StorageError(pathError, 400));
        }
        const limit = listOptions.limit ?? DEFAULT_LIST_LIMIT;
        const offset = listOptions.offset ?? 0;
        if (!Number.isInteger(limit) || limit < 1 || !Number.isInteger(offset) || offset < 0) {
          return fail(new StorageError("limit must be a positive integer and offset a non-negative one", 400));
        }
        const folder = prefix === "" ? "" : `${prefix}/`;
        const keyPrefix = objectKey(bucket, folder);
        const entries: ListedEntry[] = [];
        try {
          for await (const page of listPages(client, {
            Bucket: bucketName,
            Prefix: keyPrefix,
            Delimiter: "/",
          })) {
            for (const common of page.CommonPrefixes ?? []) {
              const name = (common.Prefix ?? "").slice(keyPrefix.length).replace(/\/$/, "");
              if (name.length === 0) continue;
              entries.push({ name, id: null, created_at: null, updated_at: null, metadata: null });
            }
            for (const item of page.Contents ?? []) {
              const name = (item.Key ?? "").slice(keyPrefix.length);
              // The folder marker itself and nested keys are not direct children.
              if (name.length === 0 || name.includes("/")) continue;
              const modified = item.LastModified ? item.LastModified.toISOString() : null;
              entries.push({
                name,
                id: item.Key ?? null,
                created_at: modified,
                updated_at: modified,
                metadata: { size: item.Size ?? 0 },
              });
            }
          }
        } catch (error) {
          return fail(toStorageError(error));
        }
        entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        return { data: entries.slice(offset, offset + limit), error: null };
      },
    };
  }

  return {
    from(bucket: LogicalBucket): ObjectBucket {
      return bucketFor(assertLogicalBucket(bucket));
    },
  };
}
