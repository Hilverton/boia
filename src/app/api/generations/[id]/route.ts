import { NextResponse } from "next/server";
import * as z from "zod";

import { getRunwareKey, requireUser } from "@/lib/dal";
import {
  GENERATIONS_BUCKET,
  imageExtensionFromContentType,
  isAllowedRunwareMediaUrl,
  paramsObject,
  referencePathsFromParams,
  signPaths,
  signReferencePaths,
  toGenerationItem,
  type GenerationRow,
  type GenerationSource,
} from "@/lib/generations";
import { objectStorage } from "@/lib/object-storage";
import { readLimited } from "@/lib/media-storage";
import { runwareFetch, RunwareApiError } from "@/lib/runware/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/safe-log";

import { isActivityPatch, parseActivityPatch, type ActivityPatch } from "../activity";
import { getLocale, getMessages } from "@/i18n/server";
import { apiGenerationsMessages } from "@/i18n/messages/app-api-generations";

export const maxDuration = 120;

const NO_STORE = { "Cache-Control": "private, no-store" };
const COLUMNS =
  "id, prompt, model_key, air, aspect_ratio, quality, image_path, image_url, video_path, video_url, cost_usd, seed, dimensions, negative_prompt, is_favorite, type, project_id, status, created_at, params, downloaded_at, viewed_at, task_uuid, media_synced, user_id";
const EXPIRY_MS = 30 * 60 * 1000;
// Same ceiling as the bucket's file_size_limit (50 MB): a bigger file could not be stored anyway.
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
// poll + download + upload stay below maxDuration (120 s).
const POLL_TIMEOUT_MS = 10_000;
const DOWNLOAD_TIMEOUT_MS = 40_000;
const UPLOAD_TIMEOUT_MS = 30_000;

const favoriteSchema = z.object({ isFavorite: z.boolean() });
const patchSchema = z.union([favoriteSchema, z.object({ cancel: z.literal(true) })]);

type Row = GenerationSource & {
  media_synced: boolean;
  task_uuid: string | null;
  user_id: string;
};

interface RawResult {
  taskUUID?: unknown;
  videoURL?: unknown;
  imageURL?: unknown;
  status?: unknown;
  progress?: unknown;
  seed?: unknown;
  cost?: unknown;
  usage?: unknown;
  message?: unknown;
  errors?: unknown;
}

interface StoredVideo {
  videoPath: string;
  mediaSynced: boolean;
}

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

function log(message: string, error: unknown): void {
  logError(message, error);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Token usage returned by Runware, kept in `params` for price calibration. */
function usageOf(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const usage: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const number = finiteNumber(raw);
    if (number !== null) {
      usage[key] = number;
      continue;
    }
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const details: Record<string, number> = {};
      for (const [detailKey, detailValue] of Object.entries(raw as Record<string, unknown>)) {
        const detailNumber = finiteNumber(detailValue);
        if (detailNumber !== null) details[detailKey] = detailNumber;
      }
      if (Object.keys(details).length > 0) usage[key] = details;
    }
  }
  return Object.keys(usage).length > 0 ? usage : null;
}

function progressOf(value: unknown): number | undefined {
  const number = finiteNumber(value);
  if (number === null) return undefined;
  return Math.max(0, Math.min(100, number));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Short, text-only Runware error, capped like the client API errors. */
function errorText(item: RawResult): string | undefined {
  if (typeof item.message === "string" && item.message) return item.message.slice(0, 300);
  if (Array.isArray(item.errors)) {
    const first = item.errors[0] as { message?: unknown } | null;
    if (first && typeof first.message === "string" && first.message) {
      return first.message.slice(0, 300);
    }
  }
  return undefined;
}

function mergeParams(existing: unknown, patch: Record<string, unknown>): GenerationRow["params"] {
  return { ...(paramsObject(existing) ?? {}), ...patch } as GenerationRow["params"];
}

function videoExtensionFromContentType(
  contentType: string | null | undefined,
): "mp4" | "webm" | null {
  if (!contentType) return null;
  const mime = contentType.split(";", 1)[0]?.trim().toLowerCase();
  if (mime === "video/mp4") return "mp4";
  if (mime === "video/webm") return "webm";
  return null;
}

async function fetchRow(id: string, userId: string): Promise<{ row: Row | null; error: unknown }> {
  const { data, error } = await createAdminClient()
    .from("generations")
    .select(COLUMNS)
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  return { row: (data as Row | null) ?? null, error };
}

/** The item the panel renders: signed media and reference URLs, plus progress while generating. */
async function generationItem(row: Row, userId: string, progress?: number) {
  const locale = await getLocale();
  const paths = [row.image_path, row.video_path].filter((path): path is string => !!path);
  const urls = await signPaths(userId, paths);
  // The references live in their own buckets and need their own signed URLs.
  const referenceUrls = await signReferencePaths(
    userId,
    referencePathsFromParams(row.params),
  );
  const generation = toGenerationItem(row, urls, referenceUrls, locale);
  if (progress !== undefined) generation.progress = progress;
  return generation;
}

async function respond(row: Row, userId: string, progress?: number) {
  const generation = await generationItem(row, userId, progress);
  return NextResponse.json({ generation }, { headers: NO_STORE });
}

/** Downloads a paid Runware video into the private bucket; null means keep the source URL. */
async function downloadVideo(
  videoUrl: string,
  userId: string,
  projectId: string,
): Promise<StoredVideo | null> {
  if (!isAllowedRunwareMediaUrl(videoUrl)) return null;

  let response: Response;
  try {
    response = await fetch(videoUrl, {
      redirect: "error",
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;

  const extension = videoExtensionFromContentType(response.headers.get("content-type"));
  if (!extension) return null;

  const declaredSize = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredSize) && declaredSize > MAX_VIDEO_BYTES) return null;

  const bytes = await readLimited(response, MAX_VIDEO_BYTES);
  if (!bytes || bytes.byteLength === 0) return null;

  const videoPath = `${userId}/${projectId}/${crypto.randomUUID()}.${extension}`;
  const uploaded = await Promise.race([
    objectStorage
      .from(GENERATIONS_BUCKET)
      .upload(videoPath, bytes, {
        contentType: extension === "mp4" ? "video/mp4" : "video/webm",
        upsert: false,
      }),
    sleep(UPLOAD_TIMEOUT_MS).then(() => ({ error: { message: "upload timed out" } })),
  ]);
  if (uploaded.error) {
    log("generations: video upload failed", uploaded.error);
    return null;
  }
  return { videoPath, mediaSynced: true };
}

/** Downloads a paid Runware image into the private bucket; null means keep the source URL. */
async function downloadImage(
  imageUrl: string,
  userId: string,
  projectId: string,
): Promise<{ path: string; mediaSynced: boolean } | null> {
  if (!isAllowedRunwareMediaUrl(imageUrl)) return null;

  let response: Response;
  try {
    response = await fetch(imageUrl, {
      redirect: "error",
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;

  const extension = imageExtensionFromContentType(response.headers.get("content-type"));
  if (!extension) return null;

  const declaredSize = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredSize) && declaredSize > MAX_IMAGE_BYTES) return null;

  const bytes = await readLimited(response, MAX_IMAGE_BYTES);
  if (!bytes || bytes.byteLength === 0) return null;

  const path = `${userId}/${projectId}/${crypto.randomUUID()}.${extension}`;
  const uploaded = await Promise.race([
    objectStorage
      .from(GENERATIONS_BUCKET)
      .upload(path, bytes, {
        contentType:
          extension === "png" ? "image/png" : extension === "jpg" ? "image/jpeg" : "image/webp",
        upsert: false,
      }),
    sleep(UPLOAD_TIMEOUT_MS).then(() => ({ error: { message: "upload timed out" } })),
  ]);
  if (uploaded.error) {
    log("generations: image upload failed", uploaded.error);
    return null;
  }
  return { path, mediaSynced: true };
}

function isDefinitiveRunwareError(error: unknown): error is RunwareApiError {
  if (!(error instanceof RunwareApiError)) return false;
  if (error.status >= 400 && error.status < 500) {
    return ![401, 408, 429].includes(error.status);
  }
  // 502 from runwareFetch carries a detail only when Runware itself sent errors[].
  return error.status === 502 && error.detail !== undefined;
}

async function removeObject(path: string | undefined): Promise<void> {
  if (!path) return;
  const { error } = await objectStorage.from(GENERATIONS_BUCKET).remove([path]);
  if (error) log("generations: orphan removal failed", error);
}

/** Marks a still-generating row as failed (owner filter + status condition) and answers with it. */
async function failRow(row: Row, userId: string, message: string) {
  const { error } = await createAdminClient()
    .from("generations")
    .update({ status: "failed", params: mergeParams(row.params, { error: message.slice(0, 300) }) })
    .eq("id", row.id)
    .eq("user_id", userId)
    .eq("status", "generating")
    .select("id");
  if (error) log("generations: failure update failed", error);
  const refreshed = await fetchRow(row.id, userId);
  return respond(!refreshed.error && refreshed.row ? refreshed.row : row, userId);
}

/**
 * Sets downloaded_at and/or viewed_at to now, each only while it is still null, so the first
 * download or view keeps its time. Answers with the updated item.
 */
async function markActivity(id: string, userId: string, patch: ActivityPatch) {
  const t = await getMessages(apiGenerationsMessages);
  const now = new Date().toISOString();
  if (patch.downloaded) {
    const { error } = await createAdminClient()
      .from("generations")
      .update({ downloaded_at: now })
      .eq("id", id)
      .eq("user_id", userId)
      .is("downloaded_at", null);
    if (error) {
      log("generations: download mark failed", error);
      return jsonError(t.updateFailed, 500);
    }
  }
  if (patch.viewed) {
    const { error } = await createAdminClient()
      .from("generations")
      .update({ viewed_at: now })
      .eq("id", id)
      .eq("user_id", userId)
      .is("viewed_at", null);
    if (error) {
      log("generations: view mark failed", error);
      return jsonError(t.updateFailed, 500);
    }
  }

  const { row, error: loadError } = await fetchRow(id, userId);
  if (loadError) {
    log("generations: activity reload failed", loadError);
    return jsonError(t.updateFailed, 500);
  }
  if (!row) return jsonError(t.notFound, 404);
  const generation = await generationItem(row, userId);
  return NextResponse.json({ ok: true, generation }, { headers: NO_STORE });
}

export async function GET(_request: Request, ctx: RouteContext<"/api/generations/[id]">) {
  const t = await getMessages(apiGenerationsMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError(t.invalidGeneration, 400);

  const { row: loaded, error: loadError } = await fetchRow(id, user.userId);
  if (loadError) {
    log("generations: load failed", loadError);
    return jsonError(t.loadFailed, 500);
  }
  if (!loaded) return jsonError(t.notFound, 404);

  let row = loaded;
  if (row.status === "generating" && row.task_uuid) {
    const age = Date.now() - new Date(row.created_at).getTime();
    // Expiry is decided only after asking Runware: a result that finished long ago must win.
    const expired = Number.isFinite(age) && age > EXPIRY_MS;

    const credential = await getRunwareKey(user.userId);
    if (credential) {
      let data: unknown[];
      try {
        data = await runwareFetch(
          credential.key,
          [{ taskType: "getResponse", taskUUID: row.task_uuid }],
          POLL_TIMEOUT_MS,
        );
      } catch (error) {
        // A definitive task error from Runware (errors[] with a message, or a 4xx other than
        // auth/rate limit) fails the row; 401, 5xx and timeouts are transient and keep it.
        if (isDefinitiveRunwareError(error)) {
          return failRow(row, user.userId, error.detail ?? "Falha na geração.");
        }
        log("generations: poll unavailable", error);
        return respond(row, user.userId);
      }

      const items = data.filter((raw): raw is RawResult => !!raw && typeof raw === "object");
      const item = items.find((candidate) => candidate.taskUUID === row.task_uuid);

      if (item?.status === "error") {
        return failRow(row, user.userId, errorText(item) ?? "Falha na geração.");
      }

      const isImage = row.type === "image";
      const rawUrl = isImage ? item?.imageURL : item?.videoURL;
      const mediaUrl =
        typeof rawUrl === "string" && isAllowedRunwareMediaUrl(rawUrl) ? rawUrl : null;
      if (item && typeof rawUrl === "string" && !mediaUrl) {
        return failRow(row, user.userId, isImage ? "URL de imagem inválida." : "URL de vídeo inválida.");
      }
      if (mediaUrl && item) {
        const storedVideo = isImage ? null : await downloadVideo(mediaUrl, user.userId, row.project_id);
        const storedImage = isImage ? await downloadImage(mediaUrl, user.userId, row.project_id) : null;
        const storedPath = storedVideo?.videoPath ?? storedImage?.path;
        const usage = usageOf(item.usage);
        const { data: updated, error: updateError } = await createAdminClient()
          .from("generations")
          .update({
            status: "ready",
            ...(isImage
              ? { image_path: storedImage?.path ?? null, image_url: mediaUrl }
              : { video_path: storedVideo?.videoPath ?? null, video_url: mediaUrl }),
            media_synced: (storedVideo?.mediaSynced ?? storedImage?.mediaSynced) ?? false,
            seed: finiteNumber(item.seed),
            cost_usd: finiteNumber(item.cost),
            ...(usage ? { params: mergeParams(row.params, { usage }) } : {}),
          })
          .eq("id", id)
          .eq("user_id", user.userId)
          .eq("status", "generating")
          .select(COLUMNS)
          .maybeSingle();

        if (updateError) {
          log("generations: finalize failed", updateError);
          await removeObject(storedPath);
          return respond(row, user.userId);
        }
        if (!updated) {
          // Another poller finalized first: discard our object, return the winner's row.
          await removeObject(storedPath);
          const refreshed = await fetchRow(id, user.userId);
          if (!refreshed.error && refreshed.row) row = refreshed.row;
          return respond(row, user.userId);
        }
        return respond(updated as Row, user.userId);
      }

      if (expired) return failRow(row, user.userId, "A geração expirou.");
      return respond(row, user.userId, progressOf(item?.progress));
    }
  }

  return respond(row, user.userId);
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/generations/[id]">) {
  const t = await getMessages(apiGenerationsMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  // Requiring JSON forces a CORS preflight for cross-site callers.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError(t.invalidGenerationData, 415);
  }

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) {
    return jsonError(t.invalidGeneration, 400);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(t.invalidGenerationData, 400);
  }
  if (isActivityPatch(body)) {
    const patch = parseActivityPatch(body);
    if (!patch) return jsonError(t.invalidGenerationData, 400);
    return markActivity(id, user.userId, patch);
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return jsonError(t.invalidGenerationData, 400);

  if ("cancel" in parsed.data) {
    const { row, error: loadError } = await fetchRow(id, user.userId);
    if (loadError) {
      log("generations: cancel lookup failed", loadError);
      return jsonError(t.updateFailed, 500);
    }
    if (!row || row.status !== "generating") {
      return jsonError(t.cannotCancel, row ? 409 : 404);
    }

    const { data, error: updateError } = await createAdminClient()
      .from("generations")
      .update({
        status: "failed",
        params: mergeParams(row.params, { cancelled: true }),
      })
      .eq("id", id)
      .eq("user_id", user.userId)
      .eq("status", "generating")
      .select("id");
    if (updateError) {
      log("generations: cancel update failed", updateError);
      return jsonError(t.updateFailed, 500);
    }
    if (!data || data.length === 0) {
      return jsonError(t.cannotCancel, 409);
    }
    // The Runware task may still be billed: there is no remote cancellation here.
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }

  const { data, error } = await createAdminClient()
    .from("generations")
    .update({ is_favorite: parsed.data.isFavorite })
    .eq("id", id)
    .eq("user_id", user.userId)
    .select("id");

  if (error) {
    log("generations: favorite update failed", error);
    return jsonError(t.updateFailed, 500);
  }
  if (!data || data.length === 0) {
    return jsonError(t.notFound, 404);
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
