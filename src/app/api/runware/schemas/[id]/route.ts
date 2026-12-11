import { NextResponse, type NextRequest } from "next/server";

import { requireUser } from "@/lib/dal";
import { getModelSchema, isKnownModel, MODEL_ID_PATTERN } from "@/lib/runware/catalog";

export async function GET(
  _request: NextRequest,
  ctx: RouteContext<"/api/runware/schemas/[id]">,
) {
  if (!(await requireUser())) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const { id } = await ctx.params;
  if (!MODEL_ID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Modelo inválido." }, { status: 400 });
  }

  try {
    // Checked outside the cached scope so unknown ids never create cache entries.
    if (!(await isKnownModel(id))) {
      return NextResponse.json({ error: "Modelo não encontrado." }, { status: 404 });
    }
    return NextResponse.json(await getModelSchema(id));
  } catch (error) {
    console.error("runware schema: unavailable", error instanceof Error ? error.message : "unknown");
    return NextResponse.json(
      { error: "Schema da Runware indisponível no momento." },
      { status: 502 },
    );
  }
}
