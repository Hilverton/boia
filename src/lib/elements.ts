import type { ElementImage, ElementTag } from "@/types";
import type { Database } from "@/types/database.types";
import {
  MAX_IMAGE_BYTES,
  parseDataUrl,
  prepareImages as prepareMediaImages,
  removeMediaObjects,
  signMediaPaths,
  uploadMediaImages,
  type ParsedDataUrl,
} from "./media-upload.ts";

// Public surface kept unchanged for the existing importers.
export { MAX_IMAGE_BYTES, parseDataUrl, type ParsedDataUrl };

export const ELEMENTS_BUCKET = "elements";
export const ELEMENTS_SIGNED_URL_TTL_S = 3600;
export const MAX_ELEMENT_IMAGES = 8;

export const ELEMENT_KINDS = ["personagem", "local", "adereco"] as const;
export const ELEMENT_STATUSES = [
  "Sem status",
  "andamento",
  "aprovado",
  "Precisa de revisão",
  "Rejeitado",
] as const;

export const ELEMENT_COLUMNS =
  "id, owner_id, name, version, handle, trigger_tag, kind, status, description, created_at, updated_at";
export const IMAGE_COLUMNS =
  "id, element_id, storage_path, thumb_path, is_cover, sort_order, created_at";

export type ElementRow = Database["public"]["Tables"]["elements"]["Row"];
export type ElementImageRow = Database["public"]["Tables"]["element_images"]["Row"];

const HANDLE_RE = /^[A-Za-z0-9_-]{1,40}$/;

/** Default handle: the element name with all whitespace removed. */
export function defaultHandle(name: string): string {
  return name.replace(/\s+/g, "");
}

export function isValidHandle(handle: string): boolean {
  return HANDLE_RE.test(handle);
}

/** Delegates to the shared helper; no max here so the existing callers keep their behavior. */
export function prepareImages(dataUrls: string[]): ParsedDataUrl[] | null {
  return prepareMediaImages(dataUrls);
}

export async function signElementPaths(
  userId: string,
  paths: string[],
  ttlSeconds: number = ELEMENTS_SIGNED_URL_TTL_S,
): Promise<Map<string, string>> {
  return signMediaPaths(userId, paths, ELEMENTS_BUCKET, ttlSeconds);
}

export async function uploadElementImages(
  userId: string,
  elementId: string,
  images: ParsedDataUrl[],
): Promise<string[]> {
  return uploadMediaImages(userId, elementId, images, ELEMENTS_BUCKET);
}

/**
 * `userId` is required: only paths under the caller's own folder are removed. The signature
 * changed from `removeElementObjects(paths)` so callers cannot skip the ownership check.
 */
export async function removeElementObjects(paths: string[], userId: string): Promise<void> {
  return removeMediaObjects(userId, paths, ELEMENTS_BUCKET);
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
  projectIds: string[] = [],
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
    projectIds,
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
