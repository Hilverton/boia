import "server-only";

import { signPaths } from "@/lib/generations";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/safe-log";
import type { Locale } from "../../i18n/config.ts";
import { runwareReferencesMessages } from "../../i18n/messages/app-lib-runware-references.ts";

export interface ResolvedVideoReference {
  id: string;
  url: string;
  /** Storage path, when the media was synced to the bucket. */
  path?: string;
  label: string;
}

export type VideoReferenceOutcome =
  | { ok: true; videos: ResolvedVideoReference[] }
  | { ok: false; status: number; error: string };

/**
 * Turns the ids of the user's own video generations into the URLs a model
 * request needs. The URL is signed from the stored path when there is one, so a
 * private bucket keeps the video private; the row is always filtered by owner.
 */
export async function resolveVideoReferences(
  userId: string,
  ids: readonly string[],
  locale: Locale = "pt-BR",
): Promise<VideoReferenceOutcome> {
  if (ids.length === 0) return { ok: true, videos: [] };
  const t = runwareReferencesMessages[locale];
  const unique = [...new Set(ids)];

  const { data, error } = await createAdminClient()
    .from("generations")
    .select("id, video_path, video_url")
    .in("id", unique)
    .eq("user_id", userId)
    .eq("type", "video");
  if (error) {
    logError("runware references: video lookup failed", error);
    return { ok: false, status: 500, error: t.generationFailed };
  }
  if (!data || data.length !== unique.length) {
    return { ok: false, status: 404, error: t.videoNotFound };
  }

  const rows = new Map(data.map((row) => [row.id, row]));
  const paths = data
    .map((row) => row.video_path)
    .filter((path): path is string => typeof path === "string" && path.length > 0);
  const signed = await signPaths(userId, paths);

  const videos: ResolvedVideoReference[] = [];
  for (const [index, id] of unique.entries()) {
    const row = rows.get(id);
    if (!row) return { ok: false, status: 404, error: t.videoNotFound };
    const url = row.video_path ? signed.get(row.video_path) : row.video_url;
    if (!url) {
      return { ok: false, status: 422, error: t.videoUnavailable };
    }
    videos.push({
      id,
      url,
      ...(row.video_path ? { path: row.video_path } : {}),
      // Stored reference label: the pt-BR value, translated for display by referenceLabelText.
      label: `Vídeo ${index + 1}`,
    });
  }

  return { ok: true, videos };
}
