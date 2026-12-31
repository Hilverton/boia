// "Recriar": the request a finished generation is replayed with. The recreate route loads the caller's
// row, builds the body here and hands it to the POST of the route that made the row (the video route for
// a video, the generate route for an image) in-process, so validation, rate limit, model gate, charge and
// cleanup all stay in that handler.
//
// Nothing here needs Supabase: Storage is injected (ReplayStorage) and the only "@/" imports are
// type-only, so `node --test` loads this file the way it loads audio-references.ts.

import type { ModelQuality } from "@/types";

import type { Locale } from "../../i18n/config.ts";
import { apiRunwareGenerateMessages } from "../../i18n/messages/app-api-runware-generate.ts";
import { recreateRequestMessages } from "../../i18n/messages/app-lib-recreate-request.ts";
import { runwareFrameImagesMessages } from "../../i18n/messages/app-lib-runware-frame-images.ts";
import { runwareReferencesMessages } from "../../i18n/messages/app-lib-runware-references.ts";
import { MAX_ATTACHMENT_CHARS, MAX_ATTACHMENTS, MAX_REQUEST_MEDIA_CHARS } from "../attachments.ts";
import { logError } from "../safe-log.ts";
import { MAX_AUDIO_REFERENCES, ownsAudioPaths } from "./audio-references.ts";
import { frameImageLabel, MAX_FRAME_IMAGES } from "./frame-images.ts";
import { MAX_VIDEO_REFERENCES, ownsVideoPaths } from "./video-reference-uploads.ts";

// pt-BR texts, kept as named constants for existing importers.
export const RECREATE_UNSUPPORTED_TYPE_ERROR = recreateRequestMessages["pt-BR"].unsupportedType;
export const RECREATE_NOT_READY_ERROR = recreateRequestMessages["pt-BR"].notReady;
export const RECREATE_INSUFFICIENT_ERROR = recreateRequestMessages["pt-BR"].insufficient;
export const RECREATE_LOOKUP_ERROR = recreateRequestMessages["pt-BR"].lookupFailed;
export const RECREATE_READ_ERROR = recreateRequestMessages["pt-BR"].readFailed;
export const RECREATE_COPY_ERROR = recreateRequestMessages["pt-BR"].copyFailed;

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
 * The part of a Storage bucket the replay uses. `exists` is a metadata lookup (HEAD, no bytes): `data`
 * carries the object's size, or is null with `error: null` for a missing object. `exists`, `download`
 * and `copy` report any other failure in `error`.
 */
export interface ReplayStorage {
  exists(path: string): Promise<{ data: { size: number } | null; error: unknown }>;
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

/** The fields of the image request that come straight from the stored row. */
export interface ImageReplayFields {
  modelId: string;
  prompt: string;
  negativePrompt?: string;
  projectId: string;
  aspectRatio: string;
  /** The `quality` column, when it is one of the generate route's values; omitted otherwise. */
  quality?: ModelQuality;
  /** `params.modelQuality`, when the original request had one. */
  modelQuality?: string;
}

/** What a video replay needs from Storage, decided from the row before any object is read. */
export interface VideoReplayPlan {
  kind: "video";
  fields: ReplayFields;
  /** Image attachments ("Anexo N"), in the order they were sent. */
  attachmentPaths: string[];
  /** First frame, then last frame, as the video route takes them. */
  framePaths: string[];
  /** Stored audio objects. The replay sends copies of them, never these paths. */
  audioPaths: string[];
  /** Stored uploaded video objects. The replay sends copies of them, never these paths. */
  videoPaths: string[];
}

/** What an image replay needs from Storage: the caller's attachments, in the order they were sent. */
export interface ImageReplayPlan {
  kind: "image";
  fields: ImageReplayFields;
  attachmentPaths: string[];
}

export type ReplayPlan = VideoReplayPlan | ImageReplayPlan;

export interface RecreateRefusal {
  ok: false;
  status: number;
  error: string;
}

export type RecreatePlanResult = { ok: true; plan: ReplayPlan } | RecreateRefusal;

/** The route an accepted replay is handed to: the video route, or the generate route for an image. */
export type RecreateTarget = "video" | "image";

export type RecreateBuild =
  | { ok: true; target: RecreateTarget; body: Record<string, unknown>; copies: string[] }
  | RecreateRefusal;

const IMAGE_MIME_BY_EXTENSION = new Map<string, string>([
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["webp", "image/webp"],
]);

/** The `quality` values the generate route accepts. */
const IMAGE_QUALITIES: readonly ModelQuality[] = ["1K", "2K", "4K"];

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
 * the whole replay rather than dropping it. The row is writable by its owner, so a list longer than
 * the generate and video routes accept (repeats counted) is refused here, before any Storage call.
 */
export function planRecreate(
  row: RecreateSource,
  userId: string,
  locale: Locale = "pt-BR",
): RecreatePlanResult {
  const t = recreateRequestMessages[locale];
  if (row.type !== "video" && row.type !== "image") return refuse(t.unsupportedType);
  if (row.status !== "ready") return refuse(t.notReady);

  const modelId = nonEmptyString(row.model_key);
  const prompt = nonEmptyString(row.prompt);
  const aspectRatio = nonEmptyString(row.aspect_ratio);
  const projectId = nonEmptyString(row.project_id);
  if (!modelId || !prompt || !aspectRatio || !projectId) {
    return refuse(t.insufficient);
  }

  const params = paramsRecord(row.params);
  if (row.type === "image") {
    const common = { modelId, prompt, aspectRatio, projectId };
    return planImageRecreate(row, userId, common, params, locale);
  }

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
      return refuse(t.insufficient);
    }
    if (storedVideoIds.length > MAX_VIDEO_REFERENCES) {
      return refuse(apiRunwareGenerateMessages[locale].tooManyReferenceVideos);
    }
    if (storedVideoIds.length > 0) referenceVideoIds = [...storedVideoIds];
  }

  const attachmentPaths: string[] = [];
  const audioPaths: string[] = [];
  const videoPaths: string[] = [];
  const frameSlots: { first?: string; last?: string } = {};
  let frameEntries = 0;
  const references: unknown[] = Array.isArray(params.references) ? params.references : [];
  for (const entry of references) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const reference = entry as Record<string, unknown>;
    if (reference.origin !== "attachment") continue;

    if (reference.kind === "image") {
      const path = reference.path;
      if (!isOwnStoragePath(userId, path) || imageMimeFromPath(path) === null) {
        return refuse(t.insufficient);
      }
      if (reference.label === frameImageLabel(0)) {
        frameSlots.first = path;
        frameEntries += 1;
      } else if (reference.label === frameImageLabel(1)) {
        frameSlots.last = path;
        frameEntries += 1;
      } else attachmentPaths.push(path);
    } else if (reference.kind === "audio") {
      const path = reference.path;
      if (typeof path !== "string" || !ownsAudioPaths(userId, [path])) {
        return refuse(t.insufficient);
      }
      audioPaths.push(path);
    } else if (reference.kind === "video") {
      const path = reference.path;
      if (typeof path !== "string" || !ownsVideoPaths(userId, [path])) {
        return refuse(t.insufficient);
      }
      videoPaths.push(path);
    }
  }

  if (attachmentPaths.length > MAX_ATTACHMENTS) {
    return refuse(runwareReferencesMessages[locale].tooManyAttached);
  }
  if (frameEntries > MAX_FRAME_IMAGES) {
    return refuse(runwareFrameImagesMessages[locale].maxFrames(MAX_FRAME_IMAGES));
  }
  if (audioPaths.length > MAX_AUDIO_REFERENCES) {
    return refuse(runwareReferencesMessages[locale].tooManyAudio);
  }
  if (videoPaths.length > MAX_VIDEO_REFERENCES) {
    return refuse(apiRunwareGenerateMessages[locale].tooManyReferenceVideos);
  }

  // A last frame without a first one would reach the video route as the first frame.
  if (frameSlots.last !== undefined && frameSlots.first === undefined) {
    return refuse(t.insufficient);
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
      kind: "video",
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
      videoPaths,
    },
  };
}

/**
 * Decides what an image replay sends from one row. Only the caller's own image attachments are replayed,
 * in the order they were sent: an image has no frames and no audio. Element references are skipped, as
 * for a video. Every path is checked before any Storage call.
 */
function planImageRecreate(
  row: RecreateSource,
  userId: string,
  common: { modelId: string; prompt: string; aspectRatio: string; projectId: string },
  params: Record<string, unknown>,
  locale: Locale,
): RecreatePlanResult {
  const t = recreateRequestMessages[locale];
  const attachmentPaths: string[] = [];
  const references: unknown[] = Array.isArray(params.references) ? params.references : [];
  for (const entry of references) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const reference = entry as Record<string, unknown>;
    if (reference.origin !== "attachment" || reference.kind !== "image") continue;

    const path = reference.path;
    if (!isOwnStoragePath(userId, path) || imageMimeFromPath(path) === null) {
      return refuse(t.insufficient);
    }
    attachmentPaths.push(path);
  }
  if (attachmentPaths.length > MAX_ATTACHMENTS) {
    return refuse(runwareReferencesMessages[locale].tooManyAttached);
  }

  const negativePrompt = nonEmptyString(row.negative_prompt);
  const quality = IMAGE_QUALITIES.find((value) => value === row.quality);
  const modelQuality = nonEmptyString(params.modelQuality);
  return {
    ok: true,
    plan: {
      kind: "image",
      fields: {
        ...common,
        ...(negativePrompt !== undefined ? { negativePrompt } : {}),
        ...(quality !== undefined ? { quality } : {}),
        ...(modelQuality !== undefined ? { modelQuality } : {}),
      },
      attachmentPaths,
    },
  };
}

/**
 * The JSON body the generate route takes for one image: the row's fields, `count` 1 (each row of a batch
 * is one image) and the caller's attachments as data URLs. Element references are not sent: the route
 * re-resolves the `@handles` of the prompt.
 */
export function imageRequestBody(
  fields: ImageReplayFields,
  attachments: string[],
): Record<string, unknown> {
  return {
    modelId: fields.modelId,
    prompt: fields.prompt,
    projectId: fields.projectId,
    aspectRatio: fields.aspectRatio,
    count: 1,
    ignoreMissing: false,
    ...(fields.negativePrompt !== undefined ? { negativePrompt: fields.negativePrompt } : {}),
    ...(fields.quality !== undefined ? { quality: fields.quality } : {}),
    ...(fields.modelQuality !== undefined ? { modelQuality: fields.modelQuality } : {}),
    ...(attachments.length > 0 ? { attachments } : {}),
  };
}

/**
 * The JSON body a browser would send for this generation: the row's fields plus the media, in the
 * shape the video route's schema reads. `ignoreMissing`, `seed` and `taskUUID` are not replayed.
 */
export function videoRequestBody(
  fields: ReplayFields,
  media: {
    attachments: string[];
    frameImages: string[];
    referenceAudioPaths: string[];
    referenceVideoPaths: string[];
  },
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
    ...(media.referenceVideoPaths.length > 0
      ? { referenceVideoPaths: media.referenceVideoPaths }
      : {}),
  };
}

/**
 * The size of each object, in order, from metadata only; null when any of them is missing. Throws when
 * a lookup fails or reports no size, since the bytes to be read could then not be bounded.
 */
async function objectSizes(storage: ReplayStorage, paths: string[]): Promise<number[] | null> {
  const found = await Promise.all(paths.map((path) => storage.exists(path)));
  const sizes: number[] = [];
  for (const { data, error } of found) {
    if (error) throw error;
    if (!data) return null;
    if (!Number.isFinite(data.size) || data.size < 0) throw new Error("object size unknown");
    sizes.push(data.size);
  }
  return sizes;
}

/** Length of the `data:` URLs the images would become, the unit the routes limit a request by. */
function dataUrlChars(paths: string[], sizes: number[]): number {
  return paths.reduce((total, path, index) => {
    const prefix = `data:${imageMimeFromPath(path)};base64,`;
    return total + prefix.length + Math.ceil(sizes[index] / 3) * 4;
  }, 0);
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
 * Checks that every stored attachment of an image is still there and reads the images back as data
 * URLs. An image replay creates no Storage object, so there is nothing to copy or to clean up.
 */
async function buildImageReplay(
  plan: ImageReplayPlan,
  storage: ReplayStorage,
  locale: Locale,
): Promise<RecreateBuild> {
  const t = recreateRequestMessages[locale];
  try {
    const sizes = await objectSizes(storage, plan.attachmentPaths);
    if (!sizes) return refuse(t.insufficient);
    if (dataUrlChars(plan.attachmentPaths, sizes) > MAX_ATTACHMENT_CHARS) {
      return refuse(apiRunwareGenerateMessages[locale].attachmentsTooLarge);
    }
  } catch (error) {
    logError("recreate: storage lookup failed", error);
    return refuse(t.lookupFailed, 500);
  }

  let attachments: string[];
  try {
    attachments = await Promise.all(plan.attachmentPaths.map((path) => imageDataUrl(storage, path)));
  } catch (error) {
    logError("recreate: attachment read failed", error);
    return refuse(t.readFailed, 500);
  }

  return {
    ok: true,
    target: "image",
    body: imageRequestBody(plan.fields, attachments),
    copies: [],
  };
}

/**
 * Plans the replay, checks that every stored object is still there, reads the images back as data
 * URLs and copies each audio/video object to a new path under `<userId>/references/`. Refusals come
 * before any copy. A failed copy removes the copies already made, so nothing is left behind on
 * failure. On success the caller owns `copies`: it keeps them when the replayed route accepts the
 * task and discards them otherwise. An image replay has no copies.
 */
export async function buildRecreateRequest(input: {
  row: RecreateSource;
  userId: string;
  storage: ReplayStorage;
  /** Language of the refusal messages; pt-BR when omitted. */
  locale?: Locale;
}): Promise<RecreateBuild> {
  const locale = input.locale ?? "pt-BR";
  const t = recreateRequestMessages[locale];
  const planned = planRecreate(input.row, input.userId, locale);
  if (!planned.ok) return planned;
  const plan = planned.plan;
  const { storage, userId } = input;

  if (plan.kind === "image") return buildImageReplay(plan, storage, locale);
  const { fields, attachmentPaths, framePaths, audioPaths, videoPaths } = plan;

  try {
    // Images come first: theirs are the only bytes read here, audio and video are copied in Storage.
    const imagePaths = [...attachmentPaths, ...framePaths];
    const sizes = await objectSizes(storage, [...imagePaths, ...audioPaths, ...videoPaths]);
    if (!sizes) return refuse(t.insufficient);
    if (dataUrlChars(imagePaths, sizes.slice(0, imagePaths.length)) > MAX_REQUEST_MEDIA_CHARS) {
      return refuse(apiRunwareGenerateMessages[locale].attachmentsTooLarge);
    }
  } catch (error) {
    logError("recreate: storage lookup failed", error);
    return refuse(t.lookupFailed, 500);
  }

  let attachments: string[];
  let frameImages: string[];
  try {
    attachments = await Promise.all(attachmentPaths.map((path) => imageDataUrl(storage, path)));
    frameImages = await Promise.all(framePaths.map((path) => imageDataUrl(storage, path)));
  } catch (error) {
    logError("recreate: attachment read failed", error);
    return refuse(t.readFailed, 500);
  }

  const audioCopies: string[] = [];
  const videoCopies: string[] = [];
  const copies: string[] = [];
  try {
    for (const source of audioPaths) {
      const target = `${userId}/references/${crypto.randomUUID()}.mp3`;
      const { error } = await storage.copy(source, target);
      if (error) throw error;
      audioCopies.push(target);
      copies.push(target);
    }
    for (const source of videoPaths) {
      const ext = source.endsWith(".webm") ? "webm" : "mp4";
      const target = `${userId}/references/${crypto.randomUUID()}.${ext}`;
      const { error } = await storage.copy(source, target);
      if (error) throw error;
      videoCopies.push(target);
      copies.push(target);
    }
  } catch (error) {
    logError("recreate: media copy failed", error);
    await discardReplayCopies(storage, copies);
    return refuse(t.copyFailed, 500);
  }

  return {
    ok: true,
    target: "video",
    body: videoRequestBody(fields, {
      attachments,
      frameImages,
      referenceAudioPaths: audioCopies,
      referenceVideoPaths: videoCopies,
    }),
    copies,
  };
}
