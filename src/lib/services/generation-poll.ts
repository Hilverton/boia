import "server-only";

import { NextResponse } from "next/server";

import { getLocale } from "@/i18n/server";
import { getRunwareKey } from "@/lib/dal";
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
import { readLimited } from "@/lib/media-storage";
import { objectStorage } from "@/lib/object-storage";
import { runwareFetch, RunwareApiError } from "@/lib/runware/client";
import { createSingleFlight } from "@/lib/services/generation-poll-single-flight";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/safe-log";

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

/** A generation row as the poll and the PATCH route read it. */
export type Row = GenerationSource & {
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

export function mergeParams(existing: unknown, patch: Record<string, unknown>): GenerationRow["params"] {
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

/** The generation row of `userId` with this id; `row` is null when there is none. */
export async function fetchRow(id: string, userId: string): Promise<{ row: Row | null; error: unknown }> {
  const { data, error } = await createAdminClient()
    .from("generations")
    .select(COLUMNS)
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  return { row: (data as Row | null) ?? null, error };
}

/**
 * The item the panel renders: signed media and reference URLs, plus progress while generating.
 * `ttlSeconds` is the validity of the signed URLs (default: the web's 1 h).
 */
export async function generationItem(
  row: Row,
  userId: string,
  progress?: number,
  ttlSeconds?: number,
) {
  const paths = [row.image_path, row.video_path].filter((path): path is string => !!path);
  const urls = await signPaths(userId, paths, ttlSeconds);
  // The references live in their own buckets and need their own signed URLs.
  const referenceUrls = await signReferencePaths(
    userId,
    referencePathsFromParams(row.params),
    ttlSeconds,
  );
  const locale = await getLocale();
  const generation = toGenerationItem(row, urls, referenceUrls, locale);
  if (progress !== undefined) generation.progress = progress;
  return generation;
}

async function respond(row: Row, userId: string, progress?: number, ttlSeconds?: number) {
  const generation = await generationItem(row, userId, progress, ttlSeconds);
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
async function failRow(row: Row, userId: string, message: string, ttlSeconds?: number) {
  const { error } = await createAdminClient()
    .from("generations")
    .update({ status: "failed", params: mergeParams(row.params, { error: message.slice(0, 300) }) })
    .eq("id", row.id)
    .eq("user_id", userId)
    .eq("status", "generating")
    .select("id");
  if (error) log("generations: failure update failed", error);
  const refreshed = await fetchRow(row.id, userId);
  return respond(
    !refreshed.error && refreshed.row ? refreshed.row : row,
    userId,
    undefined,
    ttlSeconds,
  );
}

const finalizeOnce = createSingleFlight<Row>();

/** Baixa a mídia de um resultado pronto e marca a linha como ready. Devolve a linha a responder. */
async function finalizeRow(row: Row, userId: string, mediaUrl: string, item: RawResult): Promise<Row> {
  // Um poll que leu a linha antes de outro terminar chega aqui com ela já pronta: nada a baixar.
  const current = await fetchRow(row.id, userId);
  if (current.error) {
    log("generations: load failed", current.error);
    return row;
  }
  if (current.row && current.row.status !== "generating") return current.row;

  const isImage = row.type === "image";
  const storedVideo = isImage ? null : await downloadVideo(mediaUrl, userId, row.project_id);
  const storedImage = isImage ? await downloadImage(mediaUrl, userId, row.project_id) : null;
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
    .eq("id", row.id)
    .eq("user_id", userId)
    .eq("status", "generating")
    .select(COLUMNS)
    .maybeSingle();

  if (updateError) {
    log("generations: finalize failed", updateError);
    await removeObject(storedPath);
    return row;
  }
  if (!updated) {
    // Another poller (another instance) finalized first: discard our object, return the winner's row.
    await removeObject(storedPath);
    const refreshed = await fetchRow(row.id, userId);
    return !refreshed.error && refreshed.row ? refreshed.row : row;
  }
  return updated as Row;
}

/**
 * Estado atual de uma geração do usuário: consulta a Runware quando a linha ainda está gerando e
 * finaliza (baixa a mídia e marca como ready, ou marca como failed). Usado pelo GET da rota e pela
 * ferramenta MCP `generate` com `wait`. Responde com `{ generation }` ou erro JSON. `ttlSeconds` é a
 * validade dos links assinados da resposta (padrão: 1 h da web).
 */
export async function refreshGeneration(
  userId: string,
  id: string,
  ttlSeconds?: number,
): Promise<Response> {
  const { row, error: loadError } = await fetchRow(id, userId);
  if (loadError) {
    log("generations: load failed", loadError);
    return jsonError("Não foi possível carregar a geração.", 500);
  }
  if (!row) return jsonError("Geração não encontrada.", 404);

  if (row.status === "generating" && row.task_uuid) {
    const age = Date.now() - new Date(row.created_at).getTime();
    // Expiry is decided only after asking Runware: a result that finished long ago must win.
    const expired = Number.isFinite(age) && age > EXPIRY_MS;

    const credential = await getRunwareKey(userId);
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
          return failRow(row, userId, error.detail ?? "Falha na geração.", ttlSeconds);
        }
        log("generations: poll unavailable", error);
        return respond(row, userId, undefined, ttlSeconds);
      }

      const items = data.filter((raw): raw is RawResult => !!raw && typeof raw === "object");
      const item = items.find((candidate) => candidate.taskUUID === row.task_uuid);

      if (item?.status === "error") {
        return failRow(row, userId, errorText(item) ?? "Falha na geração.", ttlSeconds);
      }

      const isImage = row.type === "image";
      const rawUrl = isImage ? item?.imageURL : item?.videoURL;
      const mediaUrl =
        typeof rawUrl === "string" && isAllowedRunwareMediaUrl(rawUrl) ? rawUrl : null;
      if (item && typeof rawUrl === "string" && !mediaUrl) {
        return failRow(
          row,
          userId,
          isImage ? "URL de imagem inválida." : "URL de vídeo inválida.",
          ttlSeconds,
        );
      }
      if (mediaUrl && item) {
        // Polls simultâneos da mesma geração dividem um download e um upload. A chave é o id da
        // linha, não o da URL, que o Postgres aceita em outra grafia.
        const finished = await finalizeOnce(row.id, () => finalizeRow(row, userId, mediaUrl, item));
        return respond(finished, userId, undefined, ttlSeconds);
      }

      if (expired) return failRow(row, userId, "A geração expirou.", ttlSeconds);
      return respond(row, userId, progressOf(item?.progress), ttlSeconds);
    }
  }

  return respond(row, userId, undefined, ttlSeconds);
}
