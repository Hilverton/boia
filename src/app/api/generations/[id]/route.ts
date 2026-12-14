import { NextResponse } from "next/server";
import * as z from "zod";

import { requireUser } from "@/lib/dal";
import { createAdminClient } from "@/lib/supabase/admin";

const NO_STORE = { "Cache-Control": "private, no-store" };
const favoriteSchema = z.object({ isFavorite: z.boolean() });

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/generations/[id]">,
) {
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

  // Requiring JSON forces a CORS preflight for cross-site callers.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError("Dados de geração inválidos.", 415);
  }

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) {
    return jsonError("Geração inválida.", 400);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Dados de geração inválidos.", 400);
  }
  const parsed = favoriteSchema.safeParse(body);
  if (!parsed.success) return jsonError("Dados de geração inválidos.", 400);

  const { data, error } = await createAdminClient()
    .from("generations")
    .update({ is_favorite: parsed.data.isFavorite })
    .eq("id", id)
    .eq("user_id", user.userId)
    .select("id");

  if (error) {
    console.error("generations: favorite update failed", error.message);
    return jsonError("Não foi possível atualizar a geração.", 500);
  }
  if (!data || data.length === 0) {
    return jsonError("Geração não encontrada.", 404);
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
