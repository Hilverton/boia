import { NextResponse } from "next/server";
import * as z from "zod";

import { requireUser } from "@/lib/dal";
import { ELEMENT_KINDS, ELEMENT_STATUSES } from "@/lib/elements";
import { deleteElementOf, updateElementOf } from "@/lib/services/elements";
import { getMessages } from "@/i18n/server";
import { apiElementsMessages } from "@/i18n/messages/app-api-elements";

const NO_STORE = { "Cache-Control": "private, no-store" };

const patchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  version: z.string().trim().min(1).max(10).optional(),
  handle: z.string().optional(),
  kind: z.enum(ELEMENT_KINDS).optional(),
  status: z.enum(ELEMENT_STATUSES).optional(),
  description: z.string().max(1000).nullable().optional(),
  keepImageIds: z.array(z.uuid()).optional(),
  images: z.array(z.string()).max(8).optional(),
});

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/elements/[id]">) {
  const t = await getMessages(apiElementsMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  // Requiring JSON forces a CORS preflight for cross-site callers.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError(t.invalidElementData, 415);
  }

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError(t.invalidElement, 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(t.invalidElementData, 400);
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return jsonError(t.invalidElementData, 400);

  // A regra (conferências, escritas, limpeza) está no serviço; a rota só traduz o resultado.
  const outcome = await updateElementOf(user.userId, { id, ...parsed.data });
  if (!outcome.ok) {
    switch (outcome.error.code) {
      case "not-found":
        return jsonError(t.notFound, 404);
      case "max-images":
        return jsonError(t.maxImages, 400);
      case "invalid-image":
        return jsonError(t.invalidImage, 400);
      case "invalid-handle":
        return jsonError(t.invalidHandle, 400);
      case "handle-taken":
        return jsonError(t.handleTaken, 409);
      default:
        return jsonError(t.updateFailed, 500);
    }
  }
  return NextResponse.json({ element: outcome.element }, { headers: NO_STORE });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/elements/[id]">) {
  const t = await getMessages(apiElementsMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError(t.invalidElement, 400);

  const outcome = await deleteElementOf(user.userId, id);
  if (!outcome.ok) {
    if (outcome.error.code === "not-found") return jsonError(t.notFound, 404);
    return jsonError(t.deleteFailed, 500);
  }
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
