import { NextResponse } from "next/server";
import * as z from "zod";

import {
  ensureDefaultProject,
  signPaths,
  toProjectItem,
  type ProjectSummaryRow,
} from "@/lib/generations";
import { requireAccess, requireUser } from "@/lib/dal";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/safe-log";
import { getMessages } from "@/i18n/server";
import { apiProjectsMessages } from "@/i18n/messages/app-api-projects";

const NO_STORE = { "Cache-Control": "private, no-store" };

const projectSchema = z.object({
  name: z.string().trim().min(1).max(120),
  isPrivate: z.boolean(),
});

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

/** Ids of the projects the user takes part in but does not own. */
async function sharedProjectIds(userId: string): Promise<string[]> {
  const { data, error } = await createAdminClient()
    .from("project_members")
    .select("project_id")
    .eq("user_id", userId);
  if (error) {
    logError("projects: shared lookup failed", error);
    return [];
  }
  return (data ?? [])
    .map((row) => row.project_id)
    .filter((id): id is string => typeof id === "string");
}

export async function GET() {
  const t = await getMessages(apiProjectsMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  try {
    await ensureDefaultProject(user.userId);

    // The projects the user owns plus the ones shared with them.
    const memberProjects = await sharedProjectIds(user.userId);

    let query = createAdminClient()
      .from("project_summaries")
      .select("id, name, is_private, pinned, archived, owner_id, created_at, updated_at, generation_count, effective_cover_path")
      .eq("hidden", false)
      .eq("archived", false);

    if (memberProjects.length > 0) {
      query = query.or(`owner_id.eq.${user.userId},id.in.(${memberProjects.join(",")})`);
    } else {
      query = query.eq("owner_id", user.userId);
    }

    const { data, error } = await query
      // The pinned ones come first; the rest follow the most recently updated.
      .order("pinned", { ascending: false })
      .order("updated_at", { ascending: false });

    if (error) throw error;

    const rows = (data ?? []).filter(
      (row): row is ProjectSummaryRow & { id: string; name: string; is_private: boolean } =>
        !!row.id && row.name !== null && row.is_private !== null,
    );
    const coverPaths = rows
      .map((row) => row.effective_cover_path)
      .filter((path): path is string => typeof path === "string" && path.length > 0);
    const covers = await signPaths(user.userId, coverPaths);

    const projects = rows.map((row) =>
      toProjectItem(
        row,
        row.effective_cover_path ? covers.get(row.effective_cover_path) : undefined,
      ),
    );

    return NextResponse.json({ projects }, { headers: NO_STORE });
  } catch (error) {
    logError("projects: load failed", error);
    return jsonError(t.loadFailed, 500);
  }
}

export async function POST(request: Request) {
  const t = await getMessages(apiProjectsMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);
  const denied = await requireAccess("project_create");
  if (denied) return denied;

  // Requiring JSON forces a CORS preflight for cross-site callers.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError(t.invalidProjectData, 415);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(t.invalidProjectData, 400);
  }
  const parsed = projectSchema.safeParse(body);
  if (!parsed.success) return jsonError(t.invalidProjectData, 400);

  const { name, isPrivate } = parsed.data;
  const { data, error } = await createAdminClient()
    .from("projects")
    .insert({ owner_id: user.userId, name, is_private: isPrivate })
    .select("id, name, is_private, created_at, updated_at")
    .single();

  if (error || !data) {
    logError("projects: create failed", error);
    return jsonError(t.createFailed, 500);
  }

  return NextResponse.json(
    { project: toProjectItem({ ...data, generation_count: 0 }) },
    { status: 201, headers: NO_STORE },
  );
}
