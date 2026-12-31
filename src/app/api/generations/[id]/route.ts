import { NextResponse } from "next/server";
import * as z from "zod";

import { requireUser } from "@/lib/dal";
import { refreshGeneration, fetchRow, generationItem, mergeParams } from "@/lib/services/generation-poll";
import { logError } from "@/lib/safe-log";
import { createAdminClient } from "@/lib/supabase/admin";

import { isActivityPatch, parseActivityPatch, type ActivityPatch } from "../activity";
import { getMessages } from "@/i18n/server";
import { apiGenerationsMessages } from "@/i18n/messages/app-api-generations";

export const maxDuration = 120;

const NO_STORE = { "Cache-Control": "private, no-store" };

const favoriteSchema = z.object({ isFavorite: z.boolean() });
const patchSchema = z.union([favoriteSchema, z.object({ cancel: z.literal(true) })]);

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

function log(message: string, error: unknown): void {
  logError(message, error);
}

/**
 * Sets downloaded_at and/or viewed_at to now, each only while it is still null, so the first
 * download or view keeps its time. Answers with the updated item.
 */
async function markActivity(id: string, userId: string, patch: ActivityPatch) {
  const t = await getMessages(apiGenerationsMessages);
  const now = new Date().toISOString();
  if (patch.downloaded) {
    const { error } = await createAdminClient()
      .from("generations")
      .update({ downloaded_at: now })
      .eq("id", id)
      .eq("user_id", userId)
      .is("downloaded_at", null);
    if (error) {
      log("generations: download mark failed", error);
      return jsonError(t.updateFailed, 500);
    }
  }
  if (patch.viewed) {
    const { error } = await createAdminClient()
      .from("generations")
      .update({ viewed_at: now })
      .eq("id", id)
      .eq("user_id", userId)
      .is("viewed_at", null);
    if (error) {
      log("generations: view mark failed", error);
      return jsonError(t.updateFailed, 500);
    }
  }

  const { row, error: loadError } = await fetchRow(id, userId);
  if (loadError) {
    log("generations: activity reload failed", loadError);
    return jsonError(t.updateFailed, 500);
  }
  if (!row) return jsonError(t.notFound, 404);
  const generation = await generationItem(row, userId);
  return NextResponse.json({ ok: true, generation }, { headers: NO_STORE });
}

export async function GET(_request: Request, ctx: RouteContext<"/api/generations/[id]">) {
  const t = await getMessages(apiGenerationsMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError(t.invalidGeneration, 400);

  return refreshGeneration(user.userId, id);
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/generations/[id]">) {
  const t = await getMessages(apiGenerationsMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  // Requiring JSON forces a CORS preflight for cross-site callers.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError(t.invalidGenerationData, 415);
  }

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) {
    return jsonError(t.invalidGeneration, 400);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(t.invalidGenerationData, 400);
  }
  if (isActivityPatch(body)) {
    const patch = parseActivityPatch(body);
    if (!patch) return jsonError(t.invalidGenerationData, 400);
    return markActivity(id, user.userId, patch);
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return jsonError(t.invalidGenerationData, 400);

  if ("cancel" in parsed.data) {
    const { row, error: loadError } = await fetchRow(id, user.userId);
    if (loadError) {
      log("generations: cancel lookup failed", loadError);
      return jsonError(t.updateFailed, 500);
    }
    if (!row || row.status !== "generating") {
      return jsonError(t.cannotCancel, row ? 409 : 404);
    }

    const { data, error: updateError } = await createAdminClient()
      .from("generations")
      .update({
        status: "failed",
        params: mergeParams(row.params, { cancelled: true }),
      })
      .eq("id", id)
      .eq("user_id", user.userId)
      .eq("status", "generating")
      .select("id");
    if (updateError) {
      log("generations: cancel update failed", updateError);
      return jsonError(t.updateFailed, 500);
    }
    if (!data || data.length === 0) {
      return jsonError(t.cannotCancel, 409);
    }
    // The Runware task may still be billed: there is no remote cancellation here.
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }

  const { data, error } = await createAdminClient()
    .from("generations")
    .update({ is_favorite: parsed.data.isFavorite })
    .eq("id", id)
    .eq("user_id", user.userId)
    .select("id");

  if (error) {
    log("generations: favorite update failed", error);
    return jsonError(t.updateFailed, 500);
  }
  if (!data || data.length === 0) {
    return jsonError(t.notFound, 404);
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
