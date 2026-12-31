import { NextResponse } from "next/server";
import * as z from "zod";

import { requireAccess, requireUser } from "@/lib/dal";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/safe-log";
import { getMessages } from "@/i18n/server";
import { apiShareMessages } from "@/i18n/messages/app-api-share";

const NO_STORE = { "Cache-Control": "private, no-store" };

const addSchema = z.object({ email: z.email().max(254) });
const removeSchema = z.object({ userId: z.uuid() });

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

/** The members of a project: name and avatar only, never the e-mail. */
export async function GET(
  _request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const t = await getMessages(apiShareMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError(t.invalidProject, 400);

  const admin = createAdminClient();

  // The caller must take part in the project to see who else does.
  const { data: membership } = await admin
    .from("project_members")
    .select("user_id, role")
    .eq("project_id", id)
    .eq("user_id", user.userId)
    .maybeSingle();
  if (!membership) return jsonError(t.notFound, 404);

  const { data, error } = await admin
    .from("project_member_directory")
    .select("user_id, role, name, avatar_url")
    .eq("project_id", id);
  if (error) {
    logError("projects: share list failed", error);
    return jsonError(t.loadMembersFailed, 500);
  }

  const members = (data ?? [])
    .filter((row) => !!row.user_id)
    .map((row) => ({
      userId: row.user_id as string,
      role: row.role === "owner" ? ("owner" as const) : ("member" as const),
      name: row.name || t.memberFallbackName,
      ...(row.avatar_url ? { avatarUrl: row.avatar_url } : {}),
    }));

  return NextResponse.json(
    { members, canManage: membership.role === "owner" },
    { headers: NO_STORE },
  );
}

/** Invites someone to the project by e-mail. */
export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const t = await getMessages(apiShareMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);
  const denied = await requireAccess("share");
  if (denied) return denied;

  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError(t.invalidData, 415);
  }

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError(t.invalidProject, 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(t.invalidData, 400);
  }
  const parsed = addSchema.safeParse(body);
  if (!parsed.success) return jsonError(t.invalidEmail, 400);

  const admin = createAdminClient();

  // Only the owner (or a member) can invite; the owner is always a member.
  const { data: membership } = await admin
    .from("project_members")
    .select("user_id, role")
    .eq("project_id", id)
    .eq("user_id", user.userId)
    .maybeSingle();
  if (!membership) return jsonError(t.notFound, 404);

  // The invited user must exist: public.users mirrors auth.users.
  const { data: invitee } = await admin
    .from("users")
    .select("id")
    .eq("email", parsed.data.email.toLowerCase())
    .maybeSingle();
  if (!invitee) {
    return jsonError(t.accountNotFound, 404);
  }
  if (invitee.id === user.userId) {
    return jsonError(t.alreadyOwner, 409);
  }

  const { data: existing } = await admin
    .from("project_members")
    .select("user_id")
    .eq("project_id", id)
    .eq("user_id", invitee.id)
    .maybeSingle();
  if (existing) return jsonError(t.alreadyMember, 409);

  const { error } = await admin.from("project_members").insert({
    project_id: id,
    user_id: invitee.id,
    role: "member",
  });
  if (error) {
    logError("projects: share insert failed", error);
    return jsonError(t.inviteFailed, 500);
  }

  return NextResponse.json({ ok: true }, { status: 201, headers: NO_STORE });
}

/** Removes a member from the project. */
export async function DELETE(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const t = await getMessages(apiShareMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError(t.invalidData, 415);
  }

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError(t.invalidProject, 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(t.invalidData, 400);
  }
  const parsed = removeSchema.safeParse(body);
  if (!parsed.success) return jsonError(t.invalidData, 400);

  const admin = createAdminClient();

  const { data: membership } = await admin
    .from("project_members")
    .select("user_id, role")
    .eq("project_id", id)
    .eq("user_id", user.userId)
    .maybeSingle();
  if (!membership) return jsonError(t.notFound, 404);
  // The admin client skips RLS, so the owner-or-self rule is enforced here.
  if (membership.role !== "owner" && parsed.data.userId !== user.userId) {
    return jsonError(t.removeForbidden, 403);
  }

  // The owner is protected by a trigger; removing the owner is refused there.
  const { error } = await admin
    .from("project_members")
    .delete()
    .eq("project_id", id)
    .eq("user_id", parsed.data.userId);
  if (error) {
    logError("projects: share delete failed", error);
    return jsonError(t.removeFailed, 500);
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
