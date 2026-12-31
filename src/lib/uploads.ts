// Uploads persistentes do modal Uploads: validação de bytes (imagem, vídeo, MP3),
// armazenamento no bucket privado `uploads` e linha em public.uploads.
//
// O caminho no Storage é sempre `<owner_id>/<upload_id>.<ext>`: o id é gerado aqui,
// o nome e o tipo declarados pelo cliente nunca chegam ao path nem ao metadata.
// As operações de banco (admin client do Supabase) e de objeto (R2, via object-storage)
// são carregadas sob demanda para que as funções puras deste módulo possam ser testadas
// com `node --test`.

import type { UploadItem } from "@/types";
import type { Database } from "@/types/database.types";
import {
  ownPaths,
  signMediaPaths,
  validateImageBytes,
  type ParsedDataUrl,
} from "./media-upload.ts";
import { logError } from "./safe-log.ts";
import { validateAudioBytes } from "./runware/audio-references.ts";
import { validateVideoBytes } from "./runware/video-reference-uploads.ts";
import type { Locale } from "../i18n/config.ts";
import { uploadsMessages } from "../i18n/messages/app-lib-uploads.ts";

export const UPLOADS_BUCKET = "uploads";
export const UPLOADS_SIGNED_URL_TTL_S = 3600;
export const MAX_UPLOAD_LABEL_LENGTH = 200;
export const UPLOAD_COLUMNS =
  "id, owner_id, kind, label, storage_path, mime_type, size_bytes, duration_seconds, created_at";

export type UploadRow = Database["public"]["Tables"]["uploads"]["Row"];
export type UploadKind = UploadRow["kind"];

/** Admin access is lazy so the pure validators stay importable by `node --test`. */
async function admin() {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  return createAdminClient();
}

/** The `uploads` bucket in object storage (R2), loaded lazily for the same reason. */
async function uploadObjects() {
  const { objectStorage } = await import("@/lib/object-storage");
  return objectStorage.from(UPLOADS_BUCKET);
}

export type UploadBytesCheck =
  | { ok: true; kind: UploadKind; file: ParsedDataUrl }
  | {
      ok: false;
      reason: "empty" | "image-too-large" | "video-too-large" | "audio-too-large" | "unsupported";
    };

/**
 * Decides the kind of one uploaded file from its bytes only, applying the same limits as the
 * client picker: image 5 MiB (PNG/JPEG/WebP), video 25 MiB (MP4/WebM), audio 4 MiB (MP3).
 */
export function validateUploadBytes(bytes: Uint8Array): UploadBytesCheck {
  if (bytes.byteLength === 0) return { ok: false, reason: "empty" };

  const image = validateImageBytes(bytes);
  if (image.ok) return { ok: true, kind: "image", file: image.image };
  if (image.reason === "too-large") return { ok: false, reason: "image-too-large" };

  const video = validateVideoBytes(bytes);
  if (video.ok) return { ok: true, kind: "video", file: video.video };
  if (video.reason === "too-large") return { ok: false, reason: "video-too-large" };

  const audio = validateAudioBytes(bytes);
  if (audio.ok) return { ok: true, kind: "audio", file: audio.audio };
  if (audio.reason === "too-large") return { ok: false, reason: "audio-too-large" };

  return { ok: false, reason: "unsupported" };
}

/**
 * Trims a display label, drops control whitespace, caps at 200 chars and falls back by kind.
 * The fallback is written as the stored label, so `locale` is the language of the upload.
 */
export function normalizeUploadLabel(
  raw: unknown,
  kind: UploadKind,
  locale: Locale = "pt-BR",
): string {
  const text =
    typeof raw === "string"
      ? raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim()
      : "";
  if (!text) {
    const t = uploadsMessages[locale];
    if (kind === "image") return t.fallbackImage;
    if (kind === "video") return t.fallbackVideo;
    return t.fallbackAudio;
  }
  return Array.from(text).slice(0, MAX_UPLOAD_LABEL_LENGTH).join("");
}

/** Accepts a finite, non-negative duration up to 24 h as display metadata; anything else is null. */
export function parseUploadDuration(raw: unknown): number | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 86_400) return null;
  return value;
}

function toIso(value: string | null | undefined): string {
  if (!value) return new Date(0).toISOString();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString();
}

/** Maps a DB row and its signed URL into the public UploadItem shape. */
export function toUploadItem(row: UploadRow, url: string): UploadItem {
  const item: UploadItem = {
    id: row.id,
    kind: row.kind,
    label: row.label,
    url,
    mimeType: row.mime_type,
    createdAt: toIso(row.created_at),
  };
  if (row.duration_seconds !== null && row.duration_seconds !== undefined) {
    item.durationSeconds = row.duration_seconds;
  }
  return item;
}

export interface NewUploadInput {
  kind: UploadKind;
  file: ParsedDataUrl;
  label: string;
  durationSeconds: number | null;
  /** Id reservado antes do envio (ticket do MCP); sem ele, um UUID novo. */
  id?: string;
}

/**
 * Stores one validated file in `uploads/<owner_id>/<id>.<ext>` and inserts its row. If the row
 * insert fails, the object just uploaded is removed before the error is rethrown.
 */
export async function createUpload(userId: string, input: NewUploadInput): Promise<UploadRow> {
  const client = await admin();
  const id = input.id ?? crypto.randomUUID();
  const storagePath = `${userId}/${id}.${input.file.ext}`;
  const storage = await uploadObjects();

  const { error: uploadError } = await storage.upload(storagePath, input.file.bytes, {
    contentType: input.file.mime,
    upsert: false,
  });
  if (uploadError) throw uploadError;

  const { data, error: insertError } = await client
    .from("uploads")
    .insert({
      id,
      owner_id: userId,
      kind: input.kind,
      label: input.label,
      storage_path: storagePath,
      mime_type: input.file.mime,
      size_bytes: input.file.bytes.byteLength,
      duration_seconds: input.durationSeconds,
    })
    .select(UPLOAD_COLUMNS)
    .single();

  if (insertError || !data) {
    const { error: removeError } = await storage.remove([storagePath]);
    if (removeError) logError("uploads: upload rollback failed", removeError);
    throw insertError ?? new Error("upload insert returned no row");
  }

  return data as UploadRow;
}

/**
 * Lists the caller's uploads (newest first) with freshly signed URLs. `ttlSeconds` defaults to the
 * web's 1 h; the MCP passes its own validity.
 */
export async function listUploads(
  userId: string,
  ttlSeconds: number = UPLOADS_SIGNED_URL_TTL_S,
): Promise<UploadItem[]> {
  const client = await admin();
  const { data, error } = await client
    .from("uploads")
    .select(UPLOAD_COLUMNS)
    .eq("owner_id", userId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;

  const rows = (data ?? []) as UploadRow[];
  if (rows.length === 0) return [];

  const signed = await signMediaPaths(
    userId,
    rows.map((row) => row.storage_path),
    UPLOADS_BUCKET,
    ttlSeconds,
  );
  const items: UploadItem[] = [];
  for (const row of rows) {
    const url = signed.get(row.storage_path);
    if (url) items.push(toUploadItem(row, url));
  }
  return items;
}

/** Signs one upload row; returns an empty string when Storage cannot sign it right now. */
export async function signUploadRow(userId: string, row: UploadRow): Promise<string> {
  const signed = await signMediaPaths(
    userId,
    [row.storage_path],
    UPLOADS_BUCKET,
    UPLOADS_SIGNED_URL_TTL_S,
  );
  return signed.get(row.storage_path) ?? "";
}

/**
 * Deletes the caller's upload row and its Storage object. Returns false when no row belongs to
 * the caller. The object is removed first so a Storage failure leaves the row retryable.
 */
export async function deleteUpload(userId: string, id: string): Promise<boolean> {
  const client = await admin();
  const { data, error } = await client
    .from("uploads")
    .select("id, storage_path")
    .eq("id", id)
    .eq("owner_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return false;

  const storagePath = (data as { storage_path: string }).storage_path;
  if (ownPaths(userId, [storagePath]).length > 0) {
    const { error: removeError } = await (await uploadObjects()).remove([storagePath]);
    if (removeError) {
      logError("uploads: storage removal failed", removeError);
      throw removeError;
    }
  }

  const { error: deleteError } = await client
    .from("uploads")
    .delete()
    .eq("id", id)
    .eq("owner_id", userId);
  if (deleteError) throw deleteError;
  return true;
}
