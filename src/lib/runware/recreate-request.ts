// "Recriar": the video request a finished generation is replayed with. The recreate route loads the
// caller's row, builds the body here and hands it to the video route's POST in-process, so validation,
// rate limit, model gate, charge and cleanup all stay in that one handler.
//
// Nothing here needs Supabase: Storage is injected (ReplayStorage) and the only "@/" import is
// type-only, so `node --test` loads this file the way it loads audio-references.ts.

import { logError } from "../safe-log.ts";
import { ownsAudioPaths } from "./audio-references.ts";
import { frameImageLabel } from "./frame-images.ts";

export const RECREATE_NOT_VIDEO_ERROR = "Só é possível recriar gerações de vídeo.";
export const RECREATE_NOT_READY_ERROR = "Só é possível recriar gerações prontas.";
export const RECREATE_INSUFFICIENT_ERROR = "Esta geração não pode ser recriada.";
export const RECREATE_LOOKUP_ERROR = "Não foi possível verificar os anexos da geração.";
export const RECREATE_READ_ERROR = "Não foi possível ler os anexos da geração.";
export const RECREATE_COPY_ERROR = "Não foi possível copiar os áudios de referência.";

/** The `generations` columns a replay reads. */
export interface RecreateSource {
  type: string;
  status: string;
  prompt: string;
  negative_prompt: string | null;
  model_key: string | null;
  aspect_ratio: string | null;
  project_id: string | null;
  quality: string | null;
  params: unknown;
}

/**
 * The part of a Storage bucket the replay uses. `exists` resolves `data: false` for a missing object
 * and rejects on any other failure; `download` and `copy` report failure in `error`.
 */
export interface ReplayStorage {
  exists(path: string): Promise<{ data: boolean; error: unknown }>;
  download(path: string): Promise<{ data: Blob | null; error: unknown }>;
  copy(fromPath: string, toPath: string): Promise<{ error: unknown }>;
  remove(paths: string[]): Promise<void>;
}

/** The fields of the video request that come straight from the stored row. */
export interface ReplayFields {
  modelId: string;
  prompt: string;
  negativePrompt?: string;
  projectId: string;
  aspectRatio: string;
  duration?: number;
  resolution?: string;
  referenceVideoIds?: string[];
}

/** What a replay needs from Storage, decided from the row before any object is read. */
export interface ReplayPlan {
  fields: ReplayFields;
  /** Image attachments ("Anexo N"), in the order they were sent. */
  attachmentPaths: string[];
  /** First frame, then last frame, as the video route takes them. */
  framePaths: string[];
  /** Stored audio objects. The replay sends copies of them, never these paths. */
  audioPaths: string[];
}

export interface RecreateRefusal {
  ok: false;
  status: number;
  error: string;
}

export type RecreatePlanResult = { ok: true; plan: ReplayPlan } | RecreateRefusal;

export type RecreateBuild =
  | { ok: true; body: Record<string, unknown>; copies: string[] }
  | RecreateRefusal;

const IMAGE_MIME_BY_EXTENSION = new Map<string, string>([
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["webp", "image/webp"],
]);

/** MIME type of a stored image, from its file extension; null for anything but png, jpeg and webp. */
export function imageMimeFromPath(path: string): string | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  return IMAGE_MIME_BY_EXTENSION.get(name.slice(dot + 1).toLowerCase()) ?? null;
}

/**
 * True for a path under the caller's own `<userId>/` folder, with no empty, `.` or `..` segment and no
 * backslash. Every path read from a row passes this before any Storage call.
 */
export function isOwnStoragePath(userId: string, path: unknown): path is string {
  if (!userId || typeof path !== "string") return false;
  const prefix = `${userId}/`;
  if (!path.startsWith(prefix) || path.includes("\\")) return false;
  const rest = path.slice(prefix.length);
  return (
    rest.length > 0 &&
    rest.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..")
  );
}

function refuse(error: string, status = 422): RecreateRefusal {
  return { ok: false, status, error };
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function paramsRecord(params: unknown): Record<string, unknown> {
  if (params && typeof params === "object" && !Array.isArray(params)) {
    return params as Record<string, unknown>;
  }
  return {};
}

/**
 * Decides what the replay sends from one row, without touching Storage. Element references are not
 * replayed (the route re-resolves the `@handles` of the prompt); a stored attachment that cannot be
 * replayed exactly (a foreign or malformed path, an image type other than png, jpeg or webp) refuses
 * the whole replay rather than dropping it.
 */
export function planRecreate(row: RecreateSource, userId: string): RecreatePlanResult {
  if (row.type !== "video") return refuse(RECREATE_NOT_VIDEO_ERROR);
  if (row.status !== "ready") return refuse(RECREATE_NOT_READY_ERROR);

  const modelId = nonEmptyString(row.model_key);
  const prompt = nonEmptyString(row.prompt);
  const aspectRatio = nonEmptyString(row.aspect_ratio);
  const projectId = nonEmptyString(row.project_id);
  if (!modelId || !prompt || !aspectRatio || !projectId) {
    return refuse(RECREATE_INSUFFICIENT_ERROR);
  }

  const params = paramsRecord(row.params);
  const storedDuration = params.duration;
  const duration =
    typeof storedDuration === "number" && Number.isInteger(storedDuration)
      ? storedDuration
      : undefined;
  const resolution = nonEmptyString(params.resolution) ?? nonEmptyString(row.quality);
  const negativePrompt = nonEmptyString(row.negative_prompt);

  let referenceVideoIds: string[] | undefined;
  const storedVideoIds = params.referenceVideoIds;
  if (storedVideoIds !== undefined) {
    if (
      !Array.isArray(storedVideoIds) ||
      !storedVideoIds.every((id) => typeof id === "string")
    ) {
      return refuse(RECREATE_INSUFFICIENT_ERROR);
    }
    if (storedVideoIds.length > 0) referenceVideoIds = [...storedVideoIds];
  }

  const attachmentPaths: string[] = [];
  const audioPaths: string[] = [];
  const frameSlots: { first?: string; last?: string } = {};
  const references: unknown[] = Array.isArray(params.references) ? params.references : [];
  for (const entry of references) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const reference = entry as Record<string, unknown>;
    if (reference.origin !== "attachment") continue;

    if (reference.kind === "image") {
      const path = reference.path;
      if (!isOwnStoragePath(userId, path) || imageMimeFromPath(path) === null) {
        return refuse(RECREATE_INSUFFICIENT_ERROR);
      }
      if (reference.label === frameImageLabel(0)) frameSlots.first = path;
      else if (reference.label === frameImageLabel(1)) frameSlots.last = path;
      else attachmentPaths.push(path);
    } else if (reference.kind === "audio") {
      const path = reference.path;
      if (typeof path !== "string" || !ownsAudioPaths(userId, [path])) {
        return refuse(RECREATE_INSUFFICIENT_ERROR);
      }
      audioPaths.push(path);
    }
  }

  // A last frame without a first one would reach the video route as the first frame.
  if (frameSlots.last !== undefined && frameSlots.first === undefined) {
    return refuse(RECREATE_INSUFFICIENT_ERROR);
  }
  const framePaths =
    frameSlots.first === undefined
      ? []
      : frameSlots.last === undefined
        ? [frameSlots.first]
        : [frameSlots.first, frameSlots.last];

  return {
    ok: true,
    plan: {
      fields: {
        modelId,
        prompt,
        projectId,
        aspectRatio,
        ...(negativePrompt !== undefined ? { negativePrompt } : {}),
        ...(duration !== undefined ? { duration } : {}),
        ...(resolution !== undefined ? { resolution } : {}),
        ...(referenceVideoIds ? { referenceVideoIds } : {}),
      },
      attachmentPaths,
      framePaths,
      audioPaths,
    },
  };
}

/**
 * The JSON body a browser would send for this generation: the row's fields plus the media, in the
 * shape the video route's schema reads. `ignoreMissing`, `seed` and `taskUUID` are not replayed.
 */
export function videoRequestBody(
  fields: ReplayFields,
  media: { attachments: string[]; frameImages: string[]; referenceAudioPaths: string[] },
): Record<string, unknown> {
  return {
    modelId: fields.modelId,
    prompt: fields.prompt,
    projectId: fields.projectId,
    aspectRatio: fields.aspectRatio,
    ...(fields.negativePrompt !== undefined ? { negativePrompt: fields.negativePrompt } : {}),
    ...(fields.duration !== undefined ? { duration: fields.duration } : {}),
    ...(fields.resolution !== undefined ? { resolution: fields.resolution } : {}),
    ...(media.attachments.length > 0 ? { attachments: media.attachments } : {}),
    ...(media.frameImages.length > 0 ? { frameImages: media.frameImages } : {}),
    ...(fields.referenceVideoIds ? { referenceVideoIds: fields.referenceVideoIds } : {}),
    ...(media.referenceAudioPaths.length > 0
      ? { referenceAudioPaths: media.referenceAudioPaths }
      : {}),
  };
}

/** The stored image as a `data:` URL; throws when it cannot be read back. */
async function imageDataUrl(storage: ReplayStorage, path: string): Promise<string> {
  const mime = imageMimeFromPath(path);
  if (!mime) throw new Error("unsupported image type");
  const { data, error } = await storage.download(path);
  if (error || !data) throw new Error("image download failed");
  const bytes = Buffer.from(await data.arrayBuffer());
  return `data:${mime};base64,${bytes.toString("base64")}`;
}

/** Removes replay copies. Cleanup failures are logged, never thrown. */
export async function discardReplayCopies(storage: ReplayStorage, copies: string[]): Promise<void> {
  if (copies.length === 0) return;
  try {
    await storage.remove(copies);
  } catch (error) {
    logError("recreate: copy cleanup failed", error);
  }
}

/**
 * Plans the replay, checks that every stored object is still there, reads the images back as data
 * URLs and copies each audio object to a new `<userId>/references/<uuid>.mp3`. Refusals come before
 * any copy. A failed copy removes the copies already made, so nothing is left behind on failure.
 * On success the caller owns `copies`: it keeps them when the video route accepts the task and
 * discards them otherwise.
 */
export async function buildRecreateRequest(input: {
  row: RecreateSource;
  userId: string;
  storage: ReplayStorage;
}): Promise<RecreateBuild> {
  const planned = planRecreate(input.row, input.userId);
  if (!planned.ok) return planned;
  const { fields, attachmentPaths, framePaths, audioPaths } = planned.plan;
  const { storage, userId } = input;

  try {
    const found = await Promise.all(
      [...attachmentPaths, ...framePaths, ...audioPaths].map((path) => storage.exists(path)),
    );
    if (found.some((entry) => !entry.data)) return refuse(RECREATE_INSUFFICIENT_ERROR);
  } catch (error) {
    logError("recreate: storage lookup failed", error);
    return refuse(RECREATE_LOOKUP_ERROR, 500);
  }

  let attachments: string[];
  let frameImages: string[];
  try {
    attachments = await Promise.all(attachmentPaths.map((path) => imageDataUrl(storage, path)));
    frameImages = await Promise.all(framePaths.map((path) => imageDataUrl(storage, path)));
  } catch (error) {
    logError("recreate: attachment read failed", error);
    return refuse(RECREATE_READ_ERROR, 500);
  }

  const copies: string[] = [];
  try {
    for (const source of audioPaths) {
      const target = `${userId}/references/${crypto.randomUUID()}.mp3`;
      const { error } = await storage.copy(source, target);
      if (error) throw error;
      copies.push(target);
    }
  } catch (error) {
    logError("recreate: audio copy failed", error);
    await discardReplayCopies(storage, copies);
    return refuse(RECREATE_COPY_ERROR, 500);
  }

  return {
    ok: true,
    body: videoRequestBody(fields, {
      attachments,
      frameImages,
      referenceAudioPaths: copies,
    }),
    copies,
  };
}
