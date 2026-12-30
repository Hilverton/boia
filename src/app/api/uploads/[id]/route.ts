import { NextResponse } from "next/server";
import * as z from "zod";

import { requireUser } from "@/lib/dal";
import { logError } from "@/lib/safe-log";
import { deleteUpload } from "@/lib/uploads";
import { getMessages } from "@/i18n/server";
import { apiUploadsMessages } from "@/i18n/messages/app-api-uploads";

const NO_STORE = { "Cache-Control": "private, no-store" };

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/uploads/[id]">) {
  const t = await getMessages(apiUploadsMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError(t.invalidUpload, 400);

  try {
    const found = await deleteUpload(user.userId, id);
    if (!found) return jsonError(t.uploadNotFound, 404);
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    logError("uploads: delete failed", error);
    return jsonError(t.deleteFailed, 500);
  }
}
