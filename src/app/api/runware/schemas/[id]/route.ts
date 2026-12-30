import { NextResponse, type NextRequest } from "next/server";

import { requireUser } from "@/lib/dal";
import { getModelSchema, isKnownModel, MODEL_ID_PATTERN } from "@/lib/runware/catalog";
import { logError } from "@/lib/safe-log";
import { getMessages } from "@/i18n/server";
import { apiRunwareMessages } from "@/i18n/messages/app-api-runware";

export async function GET(
  _request: NextRequest,
  ctx: RouteContext<"/api/runware/schemas/[id]">,
) {
  const t = await getMessages(apiRunwareMessages);
  if (!(await requireUser())) {
    return NextResponse.json({ error: t.notAuthenticated }, { status: 401 });
  }

  const { id } = await ctx.params;
  if (!MODEL_ID_PATTERN.test(id)) {
    return NextResponse.json({ error: t.invalidModel }, { status: 400 });
  }

  try {
    // Checked outside the cached scope so unknown ids never create cache entries.
    if (!(await isKnownModel(id))) {
      return NextResponse.json({ error: t.modelNotFound }, { status: 404 });
    }
    return NextResponse.json(await getModelSchema(id));
  } catch (error) {
    logError("runware schema: unavailable", error);
    return NextResponse.json(
      { error: t.schemaUnavailable },
      { status: 502 },
    );
  }
}
