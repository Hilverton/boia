import { NextResponse } from "next/server";
import * as z from "zod";

import { requireAccess, requireUser } from "@/lib/dal";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/safe-log";
import { getMessages } from "@/i18n/server";
import { apiProjectsMessages } from "@/i18n/messages/app-api-projects";

const NO_STORE = { "Cache-Control": "private, no-store" };

const GENERATION_COLUMNS =
  "prompt, negative_prompt, model_key, air, aspect_ratio, quality, params, status, dimensions, seed, cost_usd, cost_brl, is_favorite, type, image_path, video_path, image_url, video_url, media_synced, downloaded_at, viewed_at";

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

/**
 * Copies a project into a new one owned by the caller.
 *
 * The generations are copied as rows pointing at the same stored media, so the
 * copy shows the same pictures without duplicating the files in Storage. The
 * element links are copied too: an element belongs to the owner, and the copy
 * simply points at the same elements.
 */
export async function POST(
  _request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const t = await getMessages(apiProjectsMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);
  const denied = await requireAccess("project_create");
  if (denied) return denied;

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError(t.invalidProject, 400);

  const admin = createAdminClient();

  const { data: source, error: sourceError } = await admin
    .from("projects")
    .select("id, name, is_private, cover_path")
    .eq("id", id)
    .eq("owner_id", user.userId)
    .eq("hidden", false)
    .maybeSingle();
  if (sourceError) {
    logError("projects: duplicate source failed", sourceError);
    return jsonError(t.duplicateFailed, 500);
  }
  if (!source) return jsonError(t.notFound, 404);

  const { data: created, error: createError } = await admin
    .from("projects")
    .insert({
      owner_id: user.userId,
      name: `${source.name} (cópia)`.slice(0, 120),
      is_private: source.is_private,
      cover_path: source.cover_path,
    })
    .select("id, name, is_private, pinned, archived, created_at, updated_at")
    .single();
  if (createError || !created) {
    logError("projects: duplicate insert failed", createError);
    return jsonError(t.duplicateFailed, 500);
  }

  // The generations point at the same stored media, so the copy is cheap.
  const { data: generations, error: generationsError } = await admin
    .from("generations")
    .select(GENERATION_COLUMNS)
    .eq("project_id", id)
    .eq("user_id", user.userId)
    .eq("hidden", false);
  if (generationsError) {
    logError("projects: duplicate generations failed", generationsError);
  } else if (generations && generations.length > 0) {
    const { error: insertError } = await admin.from("generations").insert(
      generations.map((row) => ({
        prompt: row.prompt,
        negative_prompt: row.negative_prompt,
        model_key: row.model_key,
        air: row.air,
        aspect_ratio: row.aspect_ratio,
        quality: row.quality,
        params: row.params,
        status: row.status,
        dimensions: row.dimensions,
        seed: row.seed,
        cost_usd: row.cost_usd,
        cost_brl: row.cost_brl,
        is_favorite: row.is_favorite,
        type: row.type,
        image_path: row.image_path,
        video_path: row.video_path,
        image_url: row.image_url,
        video_url: row.video_url,
        media_synced: row.media_synced,
        downloaded_at: row.downloaded_at,
        viewed_at: row.viewed_at,
        project_id: created.id,
        user_id: user.userId,
      })),
    );
    if (insertError) {
      logError("projects: duplicate generations insert failed", insertError);
    }
  }

  // The element links are copied as well: the elements stay owned by the
  // caller, the copy just points at the same ones.
  const { data: links, error: linksError } = await admin
    .from("project_elements")
    .select("element_id, added_by")
    .eq("project_id", id);
  if (linksError) {
    logError("projects: duplicate elements failed", linksError);
  } else if (links && links.length > 0) {
    const { error: insertError } = await admin.from("project_elements").insert(
      links.map((row) => ({
        project_id: created.id,
        element_id: row.element_id,
        added_by: user.userId,
      })),
    );
    if (insertError) {
      logError("projects: duplicate elements insert failed", insertError);
    }
  }

  return NextResponse.json(
    {
      project: {
        id: created.id,
        name: created.name,
        isPrivate: created.is_private,
        pinned: created.pinned,
        archived: created.archived,
        itemsCount: generations?.length ?? 0,
        createdAt: created.created_at,
        updatedAt: created.updated_at,
      },
    },
    { status: 201, headers: NO_STORE },
  );
}
