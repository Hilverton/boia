import "server-only";

import { activityFlags } from "@/app/api/generations/activity";
import { ELEMENTS_BUCKET } from "@/lib/elements";
import { objectStorage } from "@/lib/object-storage";
import type { LogicalBucket } from "@/lib/object-storage-rules";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  AspectRatio,
  GenerationItem,
  GenerationReference,
  ModelQuality,
  ProjectItem,
} from "@/types";
import type { Database } from "@/types/database.types";
import { logError } from "@/lib/safe-log";
import type { Locale } from "../i18n/config.ts";
import { generationsMessages } from "../i18n/messages/app-lib-generations.ts";

export const GENERATIONS_BUCKET = "generations";
export const SIGNED_URL_TTL_S = 3600;
export const RUNWARE_IMAGE_HOST_SUFFIX = "runware.ai";

export type GenerationRow = Database["public"]["Tables"]["generations"]["Row"];
export type ProjectSummaryRow = Database["public"]["Views"]["project_summaries"]["Row"];

export type GenerationSource = Pick<
  GenerationRow,
  | "id"
  | "prompt"
  | "model_key"
  | "air"
  | "aspect_ratio"
  | "quality"
  | "image_path"
  | "image_url"
  | "video_path"
  | "video_url"
  | "cost_usd"
  | "seed"
  | "dimensions"
  | "negative_prompt"
  | "is_favorite"
  | "type"
  | "project_id"
  | "status"
  | "created_at"
  | "params"
  | "downloaded_at"
  | "viewed_at"
>;

type ProjectSource = {
  id: string;
  name: string;
  is_private: boolean;
  pinned?: boolean | null;
  archived?: boolean | null;
  created_at: string | null;
  updated_at: string | null;
  generation_count?: number | null;
};

/** Maps a Runware image content type to the Storage object extension. */
export function imageExtensionFromContentType(
  contentType: string | null | undefined,
): "png" | "jpg" | "webp" | null {
  if (!contentType) return null;
  const mime = contentType.split(";", 1)[0]?.trim().toLowerCase();
  if (mime === "image/png") return "png";
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/webp") return "webp";
  return null;
}

/** Only https URLs whose host is runware.ai or one of its subdomains are accepted. */
export function isAllowedRunwareMediaUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "") return false;
  const hostname = url.hostname.toLowerCase();
  return (
    hostname === RUNWARE_IMAGE_HOST_SUFFIX ||
    hostname.endsWith("." + RUNWARE_IMAGE_HOST_SUFFIX)
  );
}

/** Image URLs follow the same rule as any other Runware media URL. */
export function isAllowedRunwareImageUrl(raw: string): boolean {
  return isAllowedRunwareMediaUrl(raw);
}

/** Supabase returns ISO 8601 timestamps; keep them normalized. */
function toIso(value: string | null | undefined): string {
  if (!value) return new Date(0).toISOString();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString();
}

/**
 * Signs Storage paths in one batch; entries with an error are ignored. Only paths under the
 * caller's own `<userId>/` folder are signed, so a forged `cover_path` cannot expose another
 * user's object (the service role would otherwise sign any path). `ttlSeconds` defaults to the
 * web's 1 h; the MCP passes its own validity.
 */
export async function signPaths(
  userId: string,
  paths: string[],
  ttlSeconds: number = SIGNED_URL_TTL_S,
): Promise<Map<string, string>> {
  const signed = new Map<string, string>();
  const own = paths.filter((path) => path.startsWith(`${userId}/`));
  if (own.length === 0) return signed;

  const { data, error } = await objectStorage
    .from(GENERATIONS_BUCKET)
    .createSignedUrls(own, ttlSeconds);

  if (error) {
    logError("generations: sign failed", error);
    return signed;
  }

  for (const entry of data ?? []) {
    if (!entry || entry.error || !entry.signedUrl || !entry.path) continue;
    signed.set(entry.path, entry.signedUrl);
  }
  return signed;
}

export function toProjectItem(row: ProjectSource, coverUrl?: string | null): ProjectItem {
  const item: ProjectItem = {
    id: row.id,
    name: row.name,
    isPrivate: row.is_private,
    pinned: row.pinned ?? false,
    archived: row.archived ?? false,
    itemsCount: Number(row.generation_count ?? 0),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
  if (coverUrl) item.coverUrl = coverUrl;
  return item;
}

/** Narrows a jsonb `params` column to a plain object, ignoring arrays and scalars. */
export function paramsObject(params: unknown): Record<string, unknown> | null {
  if (params && typeof params === "object" && !Array.isArray(params)) {
    return params as Record<string, unknown>;
  }
  return null;
}

const REFERENCE_KINDS = ["image", "video", "audio"] as const;

/**
 * Reads the reference list the generation was built from. Anything malformed is
 * dropped: the panel must not break on a row written by an older version.
 */
export function referencesFromParams(params: unknown): GenerationReference[] {
  const parsed = paramsObject(params);
  const list = parsed?.references;
  if (!Array.isArray(list)) return [];

  const references: GenerationReference[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    const label = typeof item.label === "string" ? item.label : null;
    const kind = REFERENCE_KINDS.includes(item.kind as never)
      ? (item.kind as GenerationReference["kind"])
      : null;
    const origin =
      item.origin === "element" || item.origin === "attachment" ? item.origin : null;
    if (!label || !kind || !origin) continue;

    const path =
      typeof item.path === "string" && item.path.length > 0 ? item.path : undefined;
    references.push({ label, kind, origin, ...(path ? { path } : {}) });
  }
  return references;
}

/** Storage paths of the references a generation was built from. */
export function referencePathsFromParams(params: unknown): string[] {
  const parsed = paramsObject(params);
  const list = parsed?.references;
  if (!Array.isArray(list)) return [];

  const paths: string[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const path = (entry as Record<string, unknown>).path;
    if (typeof path === "string" && path.length > 0) paths.push(path);
  }
  return paths;
}

/**
 * Signs reference paths in one batch. The references live in two buckets
 * (`generations` for uploads, `elements` for cited elements), so the bucket is
 * derived from the path. Only paths under the caller's own `<userId>/` folder
 * are signed. `ttlSeconds` defaults to the web's 1 h.
 */
export async function signReferencePaths(
  userId: string,
  paths: string[],
  ttlSeconds: number = SIGNED_URL_TTL_S,
): Promise<Map<string, string>> {
  const signed = new Map<string, string>();
  const own = paths.filter((path) => path.startsWith(`${userId}/`));
  if (own.length === 0) return signed;

  const byBucket = new Map<LogicalBucket, string[]>();
  for (const path of own) {
    // Element images live under `<userId>/<elementId>/...`; uploads under
    // `<userId>/references/...`. Both start with the owner prefix, so the
    // bucket is resolved by the second segment.
    const segment = path.split("/")[1] ?? "";
    const bucket: LogicalBucket = segment === "references" ? GENERATIONS_BUCKET : ELEMENTS_BUCKET;
    const list = byBucket.get(bucket) ?? [];
    list.push(path);
    byBucket.set(bucket, list);
  }

  for (const [bucket, bucketPaths] of byBucket) {
    const { data, error } = await objectStorage
      .from(bucket)
      .createSignedUrls(bucketPaths, ttlSeconds);
    if (error) {
      logError("generations: reference sign failed", error);
      continue;
    }
    for (const entry of data ?? []) {
      if (!entry || entry.error || !entry.signedUrl || !entry.path) continue;
      signed.set(entry.path, entry.signedUrl);
    }
  }
  return signed;
}

/**
 * Wraps the bytes in a Response body. `Uint8Array` is not a `BodyInit` on its
 * own, so it is copied into a plain ArrayBuffer.
 */
export function bytesBody(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

/**
 * The routes store these pt-BR failure texts in params.error. The stored value stays as it is;
 * only the text shown to the user follows the locale. Any other stored text (Runware's own
 * detail) is shown as stored.
 */
const STORED_FAILURES: Record<string, keyof (typeof generationsMessages)["pt-BR"]["failures"]> = {
  "Falha na geração.": "generationFailed",
  "URL de imagem inválida.": "invalidImageUrl",
  "URL de vídeo inválida.": "invalidVideoUrl",
  "A geração expirou.": "expired",
};

function storedFailureText(stored: string, locale: Locale): string {
  const key = Object.prototype.hasOwnProperty.call(STORED_FAILURES, stored)
    ? STORED_FAILURES[stored]
    : undefined;
  return key ? generationsMessages[locale].failures[key] : stored;
}

export function toGenerationItem(
  row: GenerationSource,
  urls: ReadonlyMap<string, string>,
  referenceUrls: ReadonlyMap<string, string> = new Map(),
  locale: Locale = "pt-BR",
): GenerationItem {
  const signedImage = row.image_path ? urls.get(row.image_path) : undefined;
  const signedVideo = row.video_path ? urls.get(row.video_path) : undefined;
  const imageUrl = signedImage || row.image_url || "";
  const videoUrl = signedVideo || row.video_url || undefined;

  const item: GenerationItem = {
    id: row.id,
    prompt: row.prompt,
    model: row.model_key,
    modelKey: row.model_key,
    aspectRatio: row.aspect_ratio as AspectRatio,
    imageUrl,
    status: row.status,
    cost: row.cost_usd ?? 0,
    createdAt: toIso(row.created_at),
    dimensions: row.dimensions ?? "",
    seed: Number(row.seed ?? 0),
    isFavorite: row.is_favorite,
    type: row.type,
    projectId: row.project_id,
    ...activityFlags(row),
  };

  if (videoUrl) item.videoUrl = videoUrl;
  if (row.image_path) item.imagePath = row.image_path;
  if (row.video_path) item.videoPath = row.video_path;
  if (row.quality) item.quality = row.quality as ModelQuality;
  if (row.air) item.air = row.air;
  if (row.negative_prompt) item.negativePrompt = row.negative_prompt;
  const references = referencesFromParams(row.params);
  if (references.length > 0) {
    // The signed URL is what the panel renders; the path stays as the fallback.
    item.references = references.map((reference) => {
      const url = reference.path ? referenceUrls.get(reference.path) : undefined;
      return url ? { ...reference, url } : reference;
    });
  }
  if (item.status === "failed") {
    const params = paramsObject(row.params);
    if (typeof params?.error === "string") item.error = storedFailureText(params.error, locale);
    else if (params?.cancelled === true) item.error = generationsMessages[locale].cancelled;
  }
  return item;
}

/** Creates the fallback project on first load, filtering strictly by the session owner. */
export async function ensureDefaultProject(userId: string): Promise<void> {
  const { data, error } = await createAdminClient()
    .from("projects")
    .select("id")
    .eq("owner_id", userId)
    .eq("hidden", false)
    .eq("archived", false)
    .limit(1);

  if (error) {
    logError("generations: default project lookup failed", error);
    throw error;
  }
  if (data && data.length > 0) return;

  const { data: created, error: insertError } = await createAdminClient()
    .from("projects")
    .insert({ owner_id: userId, name: DEFAULT_PROJECT_NAME, is_private: true })
    .select("id, created_at")
    .single();

  if (insertError || !created) {
    logError("generations: default project insert failed", insertError);
    throw insertError ?? new Error("default project insert failed");
  }

  await collapseDuplicateDefaults(userId, created.created_at);
}

const DEFAULT_PROJECT_NAME = "Meu projeto";
const DUPLICATE_WINDOW_MS = 10_000;

/**
 * Two simultaneous first loads can both insert the default project (there is no unique key).
 * Each caller keeps the oldest default created inside the same short window and deletes the
 * others it just raced with; the owner filter and the window keep real projects out of reach.
 */
async function collapseDuplicateDefaults(userId: string, createdAt: string): Promise<void> {
  const { data, error } = await createAdminClient()
    .from("projects")
    .select("id, created_at")
    .eq("owner_id", userId)
    .eq("hidden", false)
    .eq("name", DEFAULT_PROJECT_NAME)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error || !data) return;

  const base = new Date(createdAt).getTime();
  const racing = data.filter(
    (row) => Math.abs(new Date(row.created_at).getTime() - base) <= DUPLICATE_WINDOW_MS,
  );
  const extras = racing.slice(1).map((row) => row.id);
  if (extras.length === 0) return;

  const { error: deleteError } = await createAdminClient()
    .from("projects")
    .delete()
    .eq("owner_id", userId)
    .in("id", extras);
  if (deleteError) {
    logError("generations: duplicate default cleanup failed", deleteError);
  }
}
