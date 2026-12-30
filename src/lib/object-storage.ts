import "server-only";

import {
  createObjectStore,
  createR2Client,
  type ObjectBucket,
  type ObjectStore,
} from "./object-storage-core.ts";
import { r2BucketName, type LogicalBucket } from "./object-storage-rules.ts";

export type { LogicalBucket } from "./object-storage-rules.ts";
export type { ObjectBucket, ListedEntry, SignedUrlEntry, StorageError } from "./object-storage-core.ts";

/**
 * Armazenamento de objetos da aplicação (Cloudflare R2, bucket privado do ambiente). Só no servidor:
 * as credenciais R2_* nunca vão para o cliente. Cada bucket lógico é um prefixo de chave.
 *
 * `objectStorage.from(bucket)` devolve os métodos de sempre (upload, remove, createSignedUrls,
 * download, exists, copy, list), com `{ data, error }` como no Supabase Storage.
 */
let store: ObjectStore | null = null;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name} environment variable`);
  return value;
}

function getStore(): ObjectStore {
  if (store) return store;
  const bucketName = r2BucketName(requireEnv("R2_BUCKET"));
  if (!bucketName) throw new Error("R2_BUCKET is not a valid R2 bucket name");
  const client = createR2Client({
    accountId: requireEnv("R2_ACCOUNT_ID"),
    jurisdiction: process.env.R2_JURISDICTION,
    accessKeyId: requireEnv("R2_ACCESS_KEY_ID"),
    secretAccessKey: requireEnv("R2_SECRET_ACCESS_KEY"),
  });
  store = createObjectStore({ client, bucketName });
  return store;
}

export const objectStorage = {
  from(bucket: LogicalBucket): ObjectBucket {
    return getStore().from(bucket);
  },
};
