import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { AspectRatio, GenerationItem, ModelQuality, ProjectItem } from "@/types";
import type { Database } from "@/types/database.types";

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
>;

type ProjectSource = {
  id: string;
  name: string;
  is_private: boolean;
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
 * user's object (the service role would otherwise sign any path).
 */
export async function signPaths(userId: string, paths: string[]): Promise<Map<string, string>> {
  const signed = new Map<string, string>();
  const own = paths.filter((path) => path.startsWith(`${userId}/`));
  if (own.length === 0) return signed;

  const { data, error } = await createAdminClient()
    .storage.from(GENERATIONS_BUCKET)
    .createSignedUrls(own, SIGNED_URL_TTL_S);

  if (error) {
    console.error("generations: sign failed", error.message);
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

export function toGenerationItem(row: GenerationSource, urls: ReadonlyMap<string, string>): GenerationItem {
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
  };

  if (videoUrl) item.videoUrl = videoUrl;
  if (row.quality) item.quality = row.quality as ModelQuality;
  if (row.air) item.air = row.air;
  if (row.negative_prompt) item.negativePrompt = row.negative_prompt;
  if (item.status === "failed") {
    const params = paramsObject(row.params);
    if (typeof params?.error === "string") item.error = params.error;
    else if (params?.cancelled === true) item.error = "Geração cancelada.";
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
    .limit(1);

  if (error) {
    console.error("generations: default project lookup failed", error.message);
    throw error;
  }
  if (data && data.length > 0) return;

  const { data: created, error: insertError } = await createAdminClient()
    .from("projects")
    .insert({ owner_id: userId, name: DEFAULT_PROJECT_NAME, is_private: true })
    .select("id, created_at")
    .single();

  if (insertError || !created) {
    console.error("generations: default project insert failed", insertError?.message ?? "unknown");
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
    console.error("generations: duplicate default cleanup failed", deleteError.message);
  }
}
