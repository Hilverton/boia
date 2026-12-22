import { NextResponse } from "next/server";
import * as z from "zod";

import { requireUser } from "@/lib/dal";
import { logError } from "@/lib/safe-log";
import { deleteUpload } from "@/lib/uploads";

const NO_STORE = { "Cache-Control": "private, no-store" };

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/uploads/[id]">) {
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError("Upload inválido.", 400);

  try {
    const found = await deleteUpload(user.userId, id);
    if (!found) return jsonError("Upload não encontrado.", 404);
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    logError("uploads: delete failed", error);
    return jsonError("Não foi possível excluir o upload.", 500);
  }
}
