import type { Locale } from "../i18n/config.ts";
import { referenceFilesMessages } from "../i18n/messages/app-lib-reference-files.ts";

/**
 * Audio the user picks as a video reference. Only MP3 is accepted. The picker keeps the file
 * as a data URL (`data:audio/mpeg;base64,...`) for the duration and the chip; persisted uploads
 * are downloaded lazily from their signed URL when picked. At generate time each file is uploaded
 * as a multipart file and the generation request carries only its path.
 */
export const AUDIO_REFERENCE_MIME = "audio/mpeg";
/** Per-file size limit: 4 MiB. */
export const AUDIO_REFERENCE_MAX_BYTES = 4 * 1024 * 1024;
/**
 * Most audio references in one request, whatever the model declares. This is a count cap only:
 * audio is uploaded as files, so it is not part of the base64 budget (MAX_REQUEST_MEDIA_CHARS in
 * attachments.ts), which counts only the images and frames sent in the JSON body.
 */
export const AUDIO_REFERENCE_HARD_CAP = 5;

// pt-BR texts, kept as named constants for existing importers.
export const AUDIO_TYPE_MESSAGE = referenceFilesMessages["pt-BR"].audioType;
export const AUDIO_SIZE_MESSAGE = referenceFilesMessages["pt-BR"].audioSize;

const MP3_NAME = /\.mp3$/i;

/** True for a file the picker should check as audio: any audio MIME type or a `.mp3` name. */
export function isAudioCandidate(file: { name: string; type: string }): boolean {
  return file.type.startsWith("audio/") || MP3_NAME.test(file.name);
}

/** Why the file cannot be an audio reference, or null when it can. */
export function audioFileError(
  file: { name: string; type: string; size: number },
  locale: Locale = "pt-BR",
): string | null {
  const t = referenceFilesMessages[locale];
  if (file.type !== AUDIO_REFERENCE_MIME || !MP3_NAME.test(file.name)) {
    return t.audioType;
  }
  if (file.size > AUDIO_REFERENCE_MAX_BYTES) return t.audioSize;
  return null;
}

/**
 * How many audio references the model takes, or null when it takes none. The
 * `referenceAudios` list wins over a single `audio` input (one file).
 */
export function audioReferenceLimit(
  inputs: Readonly<Record<string, { maxItems?: number } | undefined>>,
): number | null {
  const list = inputs.referenceAudios;
  if (list) {
    const limit = Math.min(list.maxItems ?? AUDIO_REFERENCE_HARD_CAP, AUDIO_REFERENCE_HARD_CAP);
    return limit > 0 ? limit : null;
  }
  if (inputs.audio) return 1;
  return null;
}

/** `m:ss` for a duration in seconds (fraction dropped); null when there is no usable duration. */
export function formatAudioDuration(seconds: number | undefined): string | null {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return null;
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/**
 * The bytes of a base64 data URL as a Blob of its declared type, for the upload. Pure: it uses
 * only `atob`, `Uint8Array` and `Blob`, which browsers and Node both have. Throws when the
 * string is not a base64 data URL.
 */
export function audioDataUrlToBlob(dataUrl: string): Blob {
  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/]*={0,2})$/.exec(dataUrl);
  if (!match) throw new Error("unexpected audio data URL");
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: match[1] });
}

/** The file as a data URL. Only an `audio/mpeg` file yields the expected prefix. */
export function readAudioDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === "string" && result.startsWith("data:audio/mpeg;base64,")) {
        resolve(result);
      } else {
        reject(new Error("unexpected audio data URL"));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error("audio read failed"));
    reader.readAsDataURL(file);
  });
}

/**
 * Duration from the file's metadata only (no decoding). Resolves undefined when the
 * browser cannot tell or does not answer within `timeoutMs`, so the caller can omit it.
 */
export function readAudioDuration(file: Blob, timeoutMs = 5_000): Promise<number | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    let settled = false;
    const finish = (seconds: number | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      audio.removeAttribute("src");
      URL.revokeObjectURL(url);
      resolve(seconds);
    };
    const timer = setTimeout(() => finish(undefined), timeoutMs);
    audio.preload = "metadata";
    audio.onloadedmetadata = () =>
      finish(Number.isFinite(audio.duration) ? audio.duration : undefined);
    audio.onerror = () => finish(undefined);
    audio.src = url;
  });
}
