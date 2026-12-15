import type { ElementImage, ElementTag } from "@/types";
import type { Database } from "@/types/database.types";
import { logError } from "@/lib/safe-log";

export const ELEMENTS_BUCKET = "elements";
export const ELEMENTS_SIGNED_URL_TTL_S = 3600;
export const MAX_ELEMENT_IMAGES = 8;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export const ELEMENT_KINDS = ["personagem", "local", "adereco"] as const;
export const ELEMENT_STATUSES = ["Sem status", "andamento", "aprovado"] as const;

export const ELEMENT_COLUMNS =
  "id, owner_id, name, version, handle, trigger_tag, kind, status, description, created_at, updated_at";
export const IMAGE_COLUMNS =
  "id, element_id, storage_path, thumb_path, is_cover, sort_order, created_at";

export type ElementRow = Database["public"]["Tables"]["elements"]["Row"];
export type ElementImageRow = Database["public"]["Tables"]["element_images"]["Row"];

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
const HANDLE_RE = /^[A-Za-z0-9_-]{1,40}$/;

/** Synchronous admin client access, loaded lazily so this module stays importable by pure-function tests. */
async function admin() {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  return createAdminClient();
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
  if (!magicBytesMatch(mime, bytes)) return null;

  return { mime, ext: MIME_EXT[mime], bytes };
}

/** Default handle: the element name with all whitespace removed. */
export function defaultHandle(name: string): string {
  return name.replace(/\s+/g, "");
}

export function isValidHandle(handle: string): boolean {
  return HANDLE_RE.test(handle);
}

/** Parses every incoming data URL, or returns null as soon as one is invalid. */
export function prepareImages(dataUrls: string[]): ParsedDataUrl[] | null {
  const parsed: ParsedDataUrl[] = [];
  for (const dataUrl of dataUrls) {
    const image = parseDataUrl(dataUrl);
    if (!image) return null;
    parsed.push(image);
  }
  return parsed;
}

/**
 * Signs Storage paths in one batch, in the private `elements` bucket. Only paths under the caller's
 * own `<userId>/` folder are signed, so a forged path cannot expose another user's object.
 */
export async function signElementPaths(
  userId: string,
  paths: string[],
  ttlSeconds: number = ELEMENTS_SIGNED_URL_TTL_S,
): Promise<Map<string, string>> {
  const signed = new Map<string, string>();
  const own = paths.filter((path) => path.startsWith(`${userId}/`));
  if (own.length === 0) return signed;

  const { data, error } = await (await admin())
    .storage.from(ELEMENTS_BUCKET)
    .createSignedUrls(own, ttlSeconds);
  if (error) {
    logError("elements: sign failed", error);
    return signed;
  }
  for (const entry of data ?? []) {
    if (!entry || entry.error || !entry.signedUrl || !entry.path) continue;
    signed.set(entry.path, entry.signedUrl);
  }
  return signed;
}

/** Uploads new images; on any failure removes the objects already sent before rethrowing. */
export async function uploadElementImages(
  userId: string,
  elementId: string,
  images: ParsedDataUrl[],
): Promise<string[]> {
  const storage = (await admin()).storage.from(ELEMENTS_BUCKET);
  const uploaded: string[] = [];
  try {
    for (const image of images) {
      const path = `${userId}/${elementId}/${crypto.randomUUID()}.${image.ext}`;
      const { error } = await storage.upload(path, image.bytes, {
        contentType: image.mime,
        upsert: false,
      });
      if (error) throw error;
      uploaded.push(path);
    }
    return uploaded;
  } catch (error) {
    if (uploaded.length > 0) {
      const { error: removeError } = await storage.remove(uploaded);
      if (removeError) logError("elements: upload rollback failed", removeError);
    }
    throw error;
  }
}

export async function removeElementObjects(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const { error } = await (await admin())
    .storage.from(ELEMENTS_BUCKET)
    .remove(paths);
  if (error) logError("elements: storage removal failed", error);
}

export function groupImagesByElement(rows: ElementImageRow[]): Map<string, ElementImageRow[]> {
  const grouped = new Map<string, ElementImageRow[]>();
  for (const row of rows) {
    const list = grouped.get(row.element_id) ?? [];
    list.push(row);
    grouped.set(row.element_id, list);
  }
  for (const list of grouped.values()) {
    list.sort((a, b) => a.sort_order - b.sort_order);
  }
  return grouped;
}

function toIso(value: string | null | undefined): string {
  if (!value) return new Date(0).toISOString();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString();
}

/** Maps a DB row and its images into the public ElementTag shape (cover = is_cover, else first). */
export function toElementTag(
  row: ElementRow,
  images: ElementImageRow[],
  urls: ReadonlyMap<string, string>,
): ElementTag {
  const mapped: ElementImage[] = [];
  for (const image of images) {
    const url = urls.get(image.storage_path);
    if (url) mapped.push({ id: image.id, original: url, thumb: url });
  }

  const item: ElementTag = {
    id: row.id,
    name: row.name,
    version: row.version,
    handle: row.handle,
    kind: row.kind,
    status: row.status,
    triggerTag: row.trigger_tag,
    createdAt: toIso(row.created_at),
    images: mapped,
  };
  const cover = images.find((image) => image.is_cover) ?? images[0];
  const coverUrl = cover ? urls.get(cover.storage_path) : undefined;
  if (coverUrl) item.avatarUrl = coverUrl;
  if (row.description) item.description = row.description;
  return item;
}
