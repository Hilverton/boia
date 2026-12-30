import { NextResponse } from "next/server";
import * as z from "zod";

import {
  referencePathsFromParams,
  signPaths,
  signReferencePaths,
  toGenerationItem,
  type GenerationSource,
} from "@/lib/generations";
import { requireUser } from "@/lib/dal";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/safe-log";
import { getLocale, getMessages } from "@/i18n/server";
import { apiGenerationsMessages } from "@/i18n/messages/app-api-generations";

const NO_STORE = { "Cache-Control": "private, no-store" };
const COLUMNS =
  "id, prompt, model_key, air, aspect_ratio, quality, image_path, image_url, video_path, video_url, cost_usd, seed, dimensions, negative_prompt, is_favorite, type, project_id, status, created_at, params, downloaded_at, viewed_at";

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

export async function GET(request: Request) {
  const t = await getMessages(apiGenerationsMessages);
  const locale = await getLocale();
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  const projectId = new URL(request.url).searchParams.get("projectId");
  if (projectId && !z.uuid().safeParse(projectId).success) {
    return jsonError(t.invalidProject, 400);
  }

  let query = createAdminClient()
    .from("generations")
    .select(COLUMNS)
    .eq("user_id", user.userId)
    .eq("hidden", false);

  if (projectId) query = query.eq("project_id", projectId);

  const { data, error } = await query.order("created_at", { ascending: false }).limit(100);

  if (error) {
    logError("generations: load failed", error);
    return jsonError(t.listFailed, 500);
  }

  const rows = (data ?? []) as GenerationSource[];
  const paths = rows.flatMap((row) => [row.image_path, row.video_path]).filter((path): path is string => !!path);
  const urls = await signPaths(user.userId, paths);

  // The references live in their own buckets and need their own signed URLs.
  const referencePaths = rows.flatMap((row) => referencePathsFromParams(row.params));
  const referenceUrls = await signReferencePaths(user.userId, referencePaths);

  const generations = rows.map((row) => toGenerationItem(row, urls, referenceUrls, locale));

  return NextResponse.json({ generations }, { headers: NO_STORE });
}
