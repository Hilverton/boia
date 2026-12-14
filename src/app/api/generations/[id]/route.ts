import { NextResponse } from "next/server";
import * as z from "zod";

import { getRunwareKey, requireUser } from "@/lib/dal";
import {
  GENERATIONS_BUCKET,
  isAllowedRunwareMediaUrl,
  paramsObject,
  signPaths,
  toGenerationItem,
  type GenerationRow,
  type GenerationSource,
} from "@/lib/generations";
import { readLimited } from "@/lib/media-storage";
import { runwareFetch, RunwareApiError } from "@/lib/runware/client";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 120;

const NO_STORE = { "Cache-Control": "private, no-store" };
const COLUMNS =
  "id, prompt, model_key, air, aspect_ratio, quality, image_path, image_url, video_path, video_url, cost_usd, seed, dimensions, negative_prompt, is_favorite, type, project_id, status, created_at, params, task_uuid, media_synced, user_id";
const EXPIRY_MS = 30 * 60 * 1000;
// Same ceiling as the bucket's file_size_limit (50 MB): a bigger file could not be stored anyway.
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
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
  status?: unknown;
  progress?: unknown;
  seed?: unknown;
  cost?: unknown;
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
  console.error(message, error instanceof Error ? error.message : "unknown");
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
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

async function respond(row: Row, userId: string, progress?: number) {
  const paths = [row.image_path, row.video_path].filter((path): path is string => !!path);
  const urls = await signPaths(userId, paths);
  const generation = toGenerationItem(row, urls);
  if (progress !== undefined) generation.progress = progress;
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
    createAdminClient()
      .storage.from(GENERATIONS_BUCKET)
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
  const { error } = await createAdminClient().storage.from(GENERATIONS_BUCKET).remove([path]);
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

export async function GET(_request: Request, ctx: RouteContext<"/api/generations/[id]">) {
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError("Geração inválida.", 400);

  const { row: loaded, error: loadError } = await fetchRow(id, user.userId);
  if (loadError) {
    log("generations: load failed", loadError);
    return jsonError("Não foi possível carregar a geração.", 500);
  }
  if (!loaded) return jsonError("Geração não encontrada.", 404);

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

      const videoUrl =
        typeof item?.videoURL === "string" && isAllowedRunwareMediaUrl(item.videoURL)
          ? item.videoURL
          : null;
      if (item && typeof item.videoURL === "string" && !videoUrl) {
        return failRow(row, user.userId, "URL de vídeo inválida.");
      }
      if (videoUrl && item) {
        const stored = await downloadVideo(videoUrl, user.userId, row.project_id);
        const { data: updated, error: updateError } = await createAdminClient()
          .from("generations")
          .update({
            status: "ready",
            video_path: stored?.videoPath ?? null,
            video_url: videoUrl,
            media_synced: stored?.mediaSynced ?? false,
            seed: finiteNumber(item.seed),
            cost_usd: finiteNumber(item.cost),
          })
          .eq("id", id)
          .eq("user_id", user.userId)
          .eq("status", "generating")
          .select(COLUMNS)
          .maybeSingle();

        if (updateError) {
          log("generations: finalize failed", updateError);
          await removeObject(stored?.videoPath);
          return respond(row, user.userId);
        }
        if (!updated) {
          // Another poller finalized first: discard our object, return the winner's row.
          await removeObject(stored?.videoPath);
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
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

  // Requiring JSON forces a CORS preflight for cross-site callers.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError("Dados de geração inválidos.", 415);
  }

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) {
    return jsonError("Geração inválida.", 400);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Dados de geração inválidos.", 400);
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return jsonError("Dados de geração inválidos.", 400);

  if ("cancel" in parsed.data) {
    const { row, error: loadError } = await fetchRow(id, user.userId);
    if (loadError) {
      log("generations: cancel lookup failed", loadError);
      return jsonError("Não foi possível atualizar a geração.", 500);
    }
    if (!row || row.status !== "generating") {
      return jsonError("A geração não pode ser cancelada.", row ? 409 : 404);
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
      return jsonError("Não foi possível atualizar a geração.", 500);
    }
    if (!data || data.length === 0) {
      return jsonError("A geração não pode ser cancelada.", 409);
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
    return jsonError("Não foi possível atualizar a geração.", 500);
  }
  if (!data || data.length === 0) {
    return jsonError("Geração não encontrada.", 404);
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
