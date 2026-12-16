import * as z from "zod";

/**
 * Activity of a generation: when the user downloaded it and when they first saw it.
 *
 * Kept beside the route, with no `server-only` or `@/` imports, so `node --test` can load it.
 * src/lib/generations.ts cannot be loaded that way.
 */

/** The two timestamps; a null one means the user has not done that yet. */
export interface ActivityColumns {
  downloaded_at?: string | null;
  viewed_at?: string | null;
}

/** The flags the gallery filters on ("Baixados", "Não vistos"). */
export function activityFlags(row: ActivityColumns): { isDownloaded: boolean; isViewed: boolean } {
  return { isDownloaded: !!row.downloaded_at, isViewed: !!row.viewed_at };
}

// Only `true` is accepted: the route sets these flags and never clears them.
const activitySchema = z
  .strictObject({
    downloaded: z.literal(true).optional(),
    viewed: z.literal(true).optional(),
  })
  .refine((body) => body.downloaded === true || body.viewed === true, {
    message: "Nenhuma atividade informada.",
  });

export type ActivityPatch = z.infer<typeof activitySchema>;

/** A body is an activity patch when it names one of the activity keys, valid or not. */
export function isActivityPatch(body: unknown): boolean {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  return "downloaded" in body || "viewed" in body;
}

/** The flags to set, or null when the body breaks the rules: a value other than true, or an extra key. */
export function parseActivityPatch(body: unknown): ActivityPatch | null {
  const parsed = activitySchema.safeParse(body);
  return parsed.success ? parsed.data : null;
}
