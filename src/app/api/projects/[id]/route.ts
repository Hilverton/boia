import { NextResponse } from "next/server";
import * as z from "zod";

import { requireUser } from "@/lib/dal";
import { createAdminClient } from "@/lib/supabase/admin";

const NO_STORE = { "Cache-Control": "private, no-store" };

const renameSchema = z.object({ name: z.string().trim().min(1).max(120) });

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/projects/[id]">) {
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

  // Requiring JSON forces a CORS preflight for cross-site callers.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError("Dados do projeto inválidos.", 415);
  }

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError("Projeto inválido.", 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Dados do projeto inválidos.", 400);
  }
  const parsed = renameSchema.safeParse(body);
  if (!parsed.success) return jsonError("Dados do projeto inválidos.", 400);

  const { data, error } = await createAdminClient()
    .from("projects")
    .update({ name: parsed.data.name })
    .eq("id", id)
    .eq("owner_id", user.userId)
    .eq("hidden", false)
    .select("id");

  if (error) {
    console.error("projects: rename failed", error.message);
    return jsonError("Não foi possível renomear o projeto.", 500);
  }
  if (!data || data.length === 0) return jsonError("Projeto não encontrado.", 404);

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

/**
 * "Excluir" hides the project (soft delete): its generations stay in "Minhas gerações",
 * as the confirmation dialog promises, and nothing in the Storage is touched.
 */
export async function DELETE(_request: Request, ctx: RouteContext<"/api/projects/[id]">) {
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError("Projeto inválido.", 400);

  const { data, error } = await createAdminClient()
    .from("projects")
    .update({ hidden: true })
    .eq("id", id)
    .eq("owner_id", user.userId)
    .eq("hidden", false)
    .select("id");

  if (error) {
    console.error("projects: hide failed", error.message);
    return jsonError("Não foi possível excluir o projeto.", 500);
  }
  if (!data || data.length === 0) return jsonError("Projeto não encontrado.", 404);

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
