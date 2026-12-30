// Imagem compartilhada: decode/validação de data URLs, assinatura e upload/remoção
// em buckets privados. O bucket é parâmetro para que elements e skills usem o
// mesmo código. Nenhuma função aqui devolve ou loga o conteúdo da imagem.
//
// Toda assinatura e toda remoção recebe o userId e descarta paths que não
// estejam sob a pasta dele: um path forjado nunca pode expor ou apagar o
// objeto de outro usuário, mesmo vindo de uma linha do banco.

import type { LogicalBucket } from "./object-storage-rules.ts";
import { logError } from "./safe-log.ts";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export interface ParsedDataUrl {
  mime: string;
  ext: string;
  bytes: Uint8Array;
}

const ALLOWED_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MIME_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};
const DATA_URL_RE = /^data:([A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+);base64,([\s\S]*)$/i;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/** Object storage is lazy so this module stays importable by pure-function tests. */
async function storage(bucket: LogicalBucket) {
  const { objectStorage } = await import("@/lib/object-storage");
  return objectStorage.from(bucket);
}

function magicBytesMatch(mime: string, bytes: Uint8Array): boolean {
  if (mime === "image/png") {
    return (
      bytes.length >= 4 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    );
  }
  if (mime === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === "image/webp") {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

export type ImageBytesCheck =
  | { ok: true; image: ParsedDataUrl }
  | { ok: false; reason: "too-large" | "not-image" };

/**
 * Checks raw image bytes: the magic bytes decide png/jpeg/webp, and the decoded ceiling is
 * MAX_IMAGE_BYTES. Returns null-free result; callers decide the message.
 */
export function validateImageBytes(bytes: Uint8Array): ImageBytesCheck {
  let mime: string | null = null;
  if (magicBytesMatch("image/png", bytes)) mime = "image/png";
  else if (magicBytesMatch("image/jpeg", bytes)) mime = "image/jpeg";
  else if (magicBytesMatch("image/webp", bytes)) mime = "image/webp";
  if (!mime) return { ok: false, reason: "not-image" };
  if (bytes.byteLength > MAX_IMAGE_BYTES) return { ok: false, reason: "too-large" };
  return { ok: true, image: { mime, ext: MIME_EXT[mime], bytes } };
}

/**
 * Decodes a browser data URL, enforcing the allowed image mimes, the 5 MB decoded ceiling and a
 * magic-byte check so the declared mime matches the actual payload. Returns null when anything is
 * off; never logs or returns the image content.
 */
export function parseDataUrl(dataUrl: string): ParsedDataUrl | null {
  if (typeof dataUrl !== "string") return null;
  const match = DATA_URL_RE.exec(dataUrl);
  if (!match) return null;

  const mime = match[1].toLowerCase();
  if (!ALLOWED_MIMES.has(mime)) return null;

  const base64 = match[2];
  if (base64.length === 0 || base64.length % 4 !== 0) return null;
  if (!BASE64_RE.test(base64)) return null;

  // A payload above the ceiling cannot fit in this many base64 characters.
  const maxChars = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
  if (base64.length > maxChars) return null;

  let bytes: Uint8Array;
  try {
    const binary = atob(base64);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
  } catch {
    return null;
  }
  if (bytes.byteLength > MAX_IMAGE_BYTES) return null;
  const checked = validateImageBytes(bytes);
  if (!checked.ok || checked.image.mime !== mime) return null;

  return checked.image;
}

/** Parses every incoming data URL, or returns null as soon as one is invalid or above `max`. */
export function prepareImages(dataUrls: string[], max?: number): ParsedDataUrl[] | null {
  if (max !== undefined && dataUrls.length > max) return null;
  const parsed: ParsedDataUrl[] = [];
  for (const dataUrl of dataUrls) {
    const image = parseDataUrl(dataUrl);
    if (!image) return null;
    parsed.push(image);
  }
  return parsed;
}

/** Paths under the caller's own `<userId>/` folder only. */
export function ownPaths(userId: string, paths: readonly string[]): string[] {
  const prefix = `${userId}/`;
  return paths.filter((path): path is string => typeof path === "string" && path.startsWith(prefix));
}

/**
 * Signs Storage paths in one batch. Only paths under the caller's own folder are signed, so a
 * path read from a database row cannot expose another user's object.
 */
export async function signMediaPaths(
  userId: string,
  paths: readonly string[],
  bucket: LogicalBucket,
  ttlSeconds: number,
): Promise<Map<string, string>> {
  const signed = new Map<string, string>();
  const own = ownPaths(userId, paths);
  if (own.length === 0) return signed;

  const { data, error } = await (await storage(bucket)).createSignedUrls(own, ttlSeconds);
  if (error) {
    logError(`${bucket}: sign failed`, error);
    return signed;
  }
  for (const entry of data ?? []) {
    if (!entry || entry.error || !entry.signedUrl || !entry.path) continue;
    // Re-check: a signed response must not widen the set we asked for.
    if (ownPaths(userId, [entry.path]).length === 0) continue;
    signed.set(entry.path, entry.signedUrl);
  }
  return signed;
}

/** Uploads new images; on any failure removes the objects already sent before rethrowing. */
export async function uploadMediaImages(
  userId: string,
  parentId: string,
  images: ParsedDataUrl[],
  bucket: LogicalBucket,
  prefix = "",
): Promise<string[]> {
  const objects = await storage(bucket);
  const uploaded: string[] = [];
  try {
    for (const image of images) {
      const path = `${userId}/${parentId}/${prefix}${crypto.randomUUID()}.${image.ext}`;
      const { error } = await objects.upload(path, image.bytes, {
        contentType: image.mime,
        upsert: false,
      });
      if (error) throw error;
      uploaded.push(path);
    }
    return uploaded;
  } catch (error) {
    const rollback = ownPaths(userId, uploaded);
    if (rollback.length > 0) {
      const { error: removeError } = await objects.remove(rollback);
      if (removeError) logError(`${bucket}: upload rollback failed`, removeError);
    }
    throw error;
  }
}

/** Removes only paths under `userId`'s own folder; foreign paths are ignored without error. */
export async function removeMediaObjects(
  userId: string,
  paths: readonly string[],
  bucket: LogicalBucket,
): Promise<void> {
  const own = ownPaths(userId, paths);
  if (own.length === 0) return;
  const { error } = await (await storage(bucket)).remove(own);
  if (error) logError(`${bucket}: storage removal failed`, error);
}
