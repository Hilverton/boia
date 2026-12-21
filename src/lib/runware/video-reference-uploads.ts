// Video reference uploads for video generation. The client uploads each MP4/WebM as a file to
// /api/runware/video-upload, which stores it in the private `generations` bucket, so the video
// request carries only storage paths. Mirrors audio-references.ts without importing "server-only",
// so `node --test` can load the pure helpers directly.

import { signMediaPaths, uploadMediaImages, type ParsedDataUrl } from "../media-upload.ts";
import { urlsInPathOrder, type ObjectExistence } from "./audio-references.ts";

export const MAX_VIDEO_REFERENCES = 8;
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024;

export const VIDEO_BUCKET = "generations";
const VIDEO_FOLDER = "references";

/** ISO BMFF `ftyp` box at byte offset 4 (MP4 family). */
function hasMp4Signature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[4] === 0x66 && // f
    bytes[5] === 0x74 && // t
    bytes[6] === 0x79 && // y
    bytes[7] === 0x70 // p
  );
}

/** EBML header (0x1A 0x45 0xDF 0xA3) with ASCII `webm` docType inside the first 64 bytes. */
function hasWebmSignature(bytes: Uint8Array): boolean {
  if (
    bytes.length < 4 ||
    bytes[0] !== 0x1a ||
    bytes[1] !== 0x45 ||
    bytes[2] !== 0xdf ||
    bytes[3] !== 0xa3
  ) {
    return false;
  }
  const limit = Math.min(bytes.length, 64);
  for (let i = 4; i + 3 < limit; i += 1) {
    if (
      bytes[i] === 0x77 && // w
      bytes[i + 1] === 0x65 && // e
      bytes[i + 2] === 0x62 && // b
      bytes[i + 3] === 0x6d // m
    ) {
      return true;
    }
  }
  return false;
}

export type VideoBytesCheck =
  | { ok: true; video: ParsedDataUrl }
  | { ok: false; reason: "empty" | "too-large" | "not-video" };

/**
 * Checks the bytes of one uploaded video: not empty, at most MAX_VIDEO_BYTES, and matching MP4 or
 * WebM magic bytes. The stored MIME and extension are decided here; client metadata is ignored.
 */
export function validateVideoBytes(bytes: Uint8Array): VideoBytesCheck {
  if (bytes.byteLength === 0) return { ok: false, reason: "empty" };
  if (bytes.byteLength > MAX_VIDEO_BYTES) return { ok: false, reason: "too-large" };
  if (hasMp4Signature(bytes)) {
    return { ok: true, video: { mime: "video/mp4", ext: "mp4", bytes } };
  }
  if (hasWebmSignature(bytes)) {
    return { ok: true, video: { mime: "video/webm", ext: "webm", bytes } };
  }
  return { ok: false, reason: "not-video" };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const UUID_SOURCE = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** `<userId>/references/<uuid>.(mp4|webm)`, bound strictly to the caller's own folder. */
function videoPathPattern(userId: string): RegExp {
  return new RegExp(`^${escapeRegExp(userId)}/${VIDEO_FOLDER}/${UUID_SOURCE}\\.(?:mp4|webm)$`);
}

/** True when every path is a video reference object owned by `userId`. */
export function ownsVideoPaths(userId: string, paths: readonly string[]): boolean {
  const pattern = videoPathPattern(userId);
  return paths.every((path) => typeof path === "string" && pattern.test(path));
}

/** Stores validated video files under `<userId>/references/<uuid>.(mp4|webm)`. */
export function uploadVideoReferences(
  userId: string,
  videos: ParsedDataUrl[],
): Promise<string[]> {
  return uploadMediaImages(userId, VIDEO_FOLDER, videos, VIDEO_BUCKET);
}

/** Paths whose object is missing in the bucket, preserving input order. */
export async function missingVideoPaths(
  paths: readonly string[],
  bucket: ObjectExistence,
): Promise<string[]> {
  const found = await Promise.all(paths.map((path) => bucket.exists(path)));
  return paths.filter((_, index) => !found[index].data);
}

/** Signs the video reference paths in order; returns null when any path fails to sign. */
export async function signVideoReferences(
  userId: string,
  paths: readonly string[],
  ttlSeconds: number,
): Promise<string[] | null> {
  const signed = await signMediaPaths(userId, paths, VIDEO_BUCKET, ttlSeconds);
  return urlsInPathOrder(paths, signed);
}
