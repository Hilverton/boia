// Audio references for video generation. The client uploads each MP3 as a file to
// /api/runware/audio-upload, which stores it in the private `generations` bucket, so the video
// request carries only storage paths. This module validates the bytes of an upload, checks that a
// path is one the caller owns, checks that the object exists, and signs the URL that Runware
// fetches (Runware takes audio as a URL, not as base64). The pure parts are testable without
// Supabase: the admin client is loaded lazily through media-upload.ts, and this module does not
// import "server-only", so `node --test` can load it. Only the audio upload and video routes
// import it.

import type { ModelInputSpec } from "@/types";
import type { Locale } from "../../i18n/config.ts";
import { runwareReferencesMessages } from "../../i18n/messages/app-lib-runware-references.ts";
import { signMediaPaths, uploadMediaImages, type ParsedDataUrl } from "../media-upload.ts";

export const MAX_AUDIO_REFERENCES = 5;
export const MAX_AUDIO_BYTES = 4 * 1024 * 1024;

// Only MP3 for now. The `generations` bucket allows the same MIME (migration 0012).
const AUDIO_MIME = "audio/mpeg";
const AUDIO_EXT = "mp3";
export const AUDIO_BUCKET = "generations";
// Same folder as the image references, so the same owner-prefix rules apply.
const AUDIO_FOLDER = "references";

/** An ID3v2 tag, or an MPEG audio frame sync: 0xFF followed by a byte whose top three bits are set. */
function hasMp3Signature(bytes: Uint8Array): boolean {
  if (bytes.length >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return true;
  return bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
}

export type AudioBytesCheck =
  | { ok: true; audio: ParsedDataUrl }
  | { ok: false; reason: "empty" | "too-large" | "not-mp3" };

/**
 * Checks the bytes of one uploaded file: not empty, at most MAX_AUDIO_BYTES, and starting like an
 * MP3. The stored mime and extension are fixed here; the client's file name and type are never read.
 * Never logs or returns anything but the bytes.
 */
export function validateAudioBytes(bytes: Uint8Array): AudioBytesCheck {
  if (bytes.byteLength === 0) return { ok: false, reason: "empty" };
  if (bytes.byteLength > MAX_AUDIO_BYTES) return { ok: false, reason: "too-large" };
  if (!hasMp3Signature(bytes)) return { ok: false, reason: "not-mp3" };
  return { ok: true, audio: { mime: AUDIO_MIME, ext: AUDIO_EXT, bytes } };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// The uuid that crypto.randomUUID() prints: lower-case hex in the 8-4-4-4-12 shape.
const UUID_SOURCE = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * The one path shape an audio object can have: `<userId>/references/<uuid>.mp3`, with the caller's
 * own id built into the pattern. Anything else (another folder, another user, `..`, another
 * extension, an upper-case uuid, a trailing newline) does not match.
 */
function audioPathPattern(userId: string): RegExp {
  return new RegExp(`^${escapeRegExp(userId)}/${AUDIO_FOLDER}/${UUID_SOURCE}\\.${AUDIO_EXT}$`);
}

/** True when every path is an audio object of this user. An empty list is owned by anyone. */
export function ownsAudioPaths(userId: string, paths: readonly string[]): boolean {
  const pattern = audioPathPattern(userId);
  return paths.every((path) => typeof path === "string" && pattern.test(path));
}

/** The task input that carries the audio URLs, as the model's live request schema declares it. */
export interface AudioTaskTarget {
  /** `referenceAudios` takes a list of URLs; `audio` takes one URL. */
  field: "referenceAudios" | "audio";
  /** Upper bound on the number of files, or null when the schema sets none. */
  maxItems: number | null;
}

/**
 * Picks the audio input of a model from its request spec. When a model declares both, the list
 * (`referenceAudios`) wins. `audio` is a single value, so it takes one file.
 */
export function audioTaskTarget(inputs: Record<string, ModelInputSpec>): AudioTaskTarget | null {
  const list = inputs.referenceAudios;
  if (list) return { field: "referenceAudios", maxItems: list.maxItems ?? null };
  if (inputs.audio) return { field: "audio", maxItems: 1 };
  return null;
}

export type AudioGate = { ok: true; target: AudioTaskTarget } | { ok: false; error: string };

/** Checks the audio of one generation (count of at least 1) against the model's audio input. */
export function gateAudioReferences(
  inputs: Record<string, ModelInputSpec>,
  count: number,
  locale: Locale = "pt-BR",
): AudioGate {
  const t = runwareReferencesMessages[locale];
  const target = audioTaskTarget(inputs);
  if (!target) return { ok: false, error: t.noAudio };
  if (target.maxItems !== null && count > target.maxItems) {
    return {
      ok: false,
      error: target.field === "audio" ? t.onlyOneAudio : t.tooManyAudio,
    };
  }
  return { ok: true, target };
}

/** The task `inputs` entry that carries the audio URLs: a list, or the single URL for `audio`. */
export function audioTaskInputs(
  target: AudioTaskTarget,
  urls: readonly string[],
): Record<string, string | string[]> {
  if (target.field === "audio") return { audio: urls[0] };
  return { referenceAudios: [...urls] };
}

/**
 * Stores validated audio as `<userId>/references/<uuid>.mp3` in the private bucket, the same path
 * rule as the image references. On failure the objects already sent are removed.
 */
export function uploadAudioReferences(
  userId: string,
  audios: ParsedDataUrl[],
): Promise<string[]> {
  return uploadMediaImages(userId, AUDIO_FOLDER, audios, AUDIO_BUCKET);
}

/** The part of a Storage bucket client that the existence check uses. */
export interface ObjectExistence {
  /**
   * Resolves `data: false` when the object is not there. A Storage failure other than "not found"
   * rejects, so the caller never mistakes a broken lookup for a missing object.
   */
  exists(path: string): Promise<{ data: boolean; error: unknown }>;
}

/**
 * The paths whose object is not in the bucket, in the order given. The check reads the object's
 * metadata, never its bytes.
 */
export async function missingAudioPaths(
  paths: readonly string[],
  bucket: ObjectExistence,
): Promise<string[]> {
  const found = await Promise.all(paths.map((path) => bucket.exists(path)));
  return paths.filter((_, index) => !found[index].data);
}

/** The URLs in the order of `paths`, or null when any path has no signed URL. */
export function urlsInPathOrder(
  paths: readonly string[],
  signed: ReadonlyMap<string, string>,
): string[] | null {
  const urls: string[] = [];
  for (const path of paths) {
    const url = signed.get(path);
    if (!url) return null;
    urls.push(url);
  }
  return urls;
}

/** Signs the audio paths; null when Storage could not sign one of them. */
export async function signAudioReferences(
  userId: string,
  paths: readonly string[],
  ttlSeconds: number,
): Promise<string[] | null> {
  const signed = await signMediaPaths(userId, paths, AUDIO_BUCKET, ttlSeconds);
  return urlsInPathOrder(paths, signed);
}
