import type { Locale } from "../i18n/config.ts";
import { referenceFilesMessages } from "../i18n/messages/app-lib-reference-files.ts";

/**
 * Video the user picks as a video reference. MP4 and WebM are accepted, matching the private
 * `uploads` bucket. Uploaded videos are kept in the pool as File + preview URL (never
 * base64-encoded into React state); persisted uploads are downloaded lazily from their signed
 * URL when picked for a generation.
 */
export const VIDEO_REFERENCE_MIMES = ["video/mp4", "video/webm"] as const;
export const VIDEO_REFERENCE_ACCEPT = VIDEO_REFERENCE_MIMES.join(",");
/** Per-file size limit: 25 MiB (well under the 50 MiB bucket ceiling). */
export const VIDEO_REFERENCE_MAX_BYTES = 25 * 1024 * 1024;
/** Most video references in one request, matching the video route schema. */
export const VIDEO_REFERENCE_HARD_CAP = 8;

// pt-BR texts, kept as named constants for existing importers.
export const VIDEO_TYPE_MESSAGE = referenceFilesMessages["pt-BR"].videoType;
export const VIDEO_SIZE_MESSAGE = referenceFilesMessages["pt-BR"].videoSize;

const MP4_NAME = /\.mp4$/i;
const WEBM_NAME = /\.webm$/i;

/** True for a file the picker should check as video: any video MIME type or `.mp4`/`.webm` name. */
export function isVideoCandidate(file: { name: string; type: string }): boolean {
  return file.type.startsWith("video/") || MP4_NAME.test(file.name) || WEBM_NAME.test(file.name);
}

/** Why the file cannot be a video reference, or null when it can. */
export function videoFileError(
  file: { name: string; type: string; size: number },
  locale: Locale = "pt-BR",
): string | null {
  const t = referenceFilesMessages[locale];
  const isMp4 = file.type === "video/mp4" && MP4_NAME.test(file.name);
  const isWebm = file.type === "video/webm" && WEBM_NAME.test(file.name);
  if (!isMp4 && !isWebm) return t.videoType;
  if (file.size > VIDEO_REFERENCE_MAX_BYTES) return t.videoSize;
  return null;
}

/** `m:ss` for a duration in seconds (fraction dropped); null when there is no usable duration. */
export function formatVideoDuration(seconds: number | undefined): string | null {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return null;
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/**
 * Duration from the file's metadata only (no decoding). Resolves undefined when the
 * browser cannot tell or does not answer within `timeoutMs`, so the caller can omit it.
 */
export function readVideoDuration(file: Blob, timeoutMs = 5_000): Promise<number | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    let settled = false;
    const finish = (seconds: number | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute("src");
      URL.revokeObjectURL(url);
      resolve(seconds);
    };
    const timer = setTimeout(() => finish(undefined), timeoutMs);
    video.preload = "metadata";
    video.muted = true;
    video.onloadedmetadata = () =>
      finish(Number.isFinite(video.duration) ? video.duration : undefined);
    video.onerror = () => finish(undefined);
    video.src = url;
  });
}
