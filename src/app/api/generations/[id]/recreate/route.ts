import { NextResponse } from "next/server";
import * as z from "zod";

import { POST as createImage } from "@/app/api/runware/generate/route";
import { POST as createVideo } from "@/app/api/runware/video/route";
import { requireUser } from "@/lib/dal";
import { GENERATIONS_BUCKET } from "@/lib/generations";
import {
  buildRecreateRequest,
  discardReplayCopies,
  type RecreateSource,
  type ReplayStorage,
} from "@/lib/runware/recreate-request";
import { objectStorage } from "@/lib/object-storage";
import { rateLimit } from "@/lib/rate-limit";
import { removeReferenceObjects } from "@/lib/runware/reference-storage";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/safe-log";
import { getLocale, getMessages } from "@/i18n/server";
import { apiGenerationsMessages } from "@/i18n/messages/app-api-generations";

export const maxDuration = 120;

const NO_STORE = { "Cache-Control": "private, no-store" };
const COLUMNS =
  "id, type, status, prompt, negative_prompt, model_key, aspect_ratio, quality, project_id, params";

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

/** The caller's `generations` bucket, as the replay reads and copies it. */
function replayStorage(): ReplayStorage {
  const bucket = objectStorage.from(GENERATIONS_BUCKET);
  return {
    exists: (path) => bucket.exists(path),
    download: async (path) => {
      const { data, error } = await bucket.download(path);
      return { data, error };
    },
    copy: (fromPath, toPath) => bucket.copy(fromPath, toPath),
    remove: (paths) => removeReferenceObjects(paths),
  };
}

/**
 * Re-runs a finished image or video generation as it was sent. The body is built from the caller's own
 * row and handed in-process to the POST of the route that made it (the generate route for an image, the
 * video route for a video), so that route's validation, rate limit, model gate, charge and cleanup apply
 * unchanged. Its answer is returned as it is: on success 202 with that route's body (`{ generations }`
 * for an image, `{ generation }` for a video), or its own `{ error }`.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const t = await getMessages(apiGenerationsMessages);
  const locale = await getLocale();
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  // Requiring JSON forces a CORS preflight on a cross-site caller, like the sibling routes.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError(t.invalidGenerationData, 415);
  }

  // Cheap guard before the Storage downloads; the replayed route applies its own limit after this.
  const limited = rateLimit({ key: `recreate:${user.userId}`, limit: 12, windowMs: 60_000 });
  if (!limited.ok) {
    return NextResponse.json(
      { error: t.rateLimited },
      {
        status: 429,
        headers: { ...NO_STORE, "Retry-After": String(limited.retryAfterS) },
      },
    );
  }

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError(t.invalidGeneration, 400);

  const { data, error } = await createAdminClient()
    .from("generations")
    .select(COLUMNS)
    .eq("id", id)
    .eq("user_id", user.userId)
    .maybeSingle();
  if (error) {
    logError("recreate: load failed", error);
    return jsonError(t.loadFailed, 500);
  }
  if (!data) return jsonError(t.notFound, 404);

  const storage = replayStorage();
  const built = await buildRecreateRequest({
    row: data as RecreateSource,
    userId: user.userId,
    storage,
    locale,
  });
  if (!built.ok) return jsonError(built.error, built.status);

  // The replayed route takes the caller from the session of the current request (requireUser reads the
  // cookies, not this header). The cookie is forwarded anyway so the call carries what a browser's would.
  const headers: Record<string, string> = { "content-type": "application/json" };
  const cookie = request.headers.get("cookie");
  if (cookie) headers.cookie = cookie;
  const replay =
    built.target === "image"
      ? { path: "/api/runware/generate", post: createImage }
      : { path: "/api/runware/video", post: createVideo };
  const replayRequest = new Request(new URL(replay.path, request.url), {
    method: "POST",
    headers,
    body: JSON.stringify(built.body),
  });

  let response: Response;
  try {
    response = await replay.post(replayRequest);
  } catch (error) {
    // The copies are left in place on a throw: it can come after Runware accepted the task, and the
    // task may still read them. Unreferenced copies are what the orphan cleanup removes.
    logError(`recreate: ${built.target} route failed`, error);
    return jsonError(t.generationFailed, 500);
  }

  // 202 means the replayed route accepted the task, or could not tell whether it did: the copies stay.
  // Any other answer means nothing was dispatched, so the copies go. An image replay has none.
  if (response.status !== 202) await discardReplayCopies(storage, built.copies);
  return response;
}
