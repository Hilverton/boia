import { NextResponse, type NextRequest } from "next/server";

import { requireUser } from "@/lib/dal";
import { getCatalog } from "@/lib/runware/catalog";
import { logError } from "@/lib/safe-log";
import { getMessages } from "@/i18n/server";
import { apiRunwareMessages } from "@/i18n/messages/app-api-runware";

const STATUSES = ["live", "deprecated", "coming-soon", "all"] as const;
const KINDS = ["image", "video", "other"] as const;

export async function GET(request: NextRequest) {
  const t = await getMessages(apiRunwareMessages);
  if (!(await requireUser())) {
    return NextResponse.json({ error: t.notAuthenticated }, { status: 401 });
  }

  const params = request.nextUrl.searchParams;
  const status = params.get("status") ?? "live";
  const kind = params.get("kind");
  if (!(STATUSES as readonly string[]).includes(status)) {
    return NextResponse.json({ error: t.invalidStatusParam }, { status: 400 });
  }
  if (kind && !(KINDS as readonly string[]).includes(kind)) {
    return NextResponse.json({ error: t.invalidKindParam }, { status: 400 });
  }

  const capability = params.get("capability");
  const creator = params.get("creator")?.toLowerCase();
  const q = params.get("q")?.trim().toLowerCase().slice(0, 100);

  try {
    const models = (await getCatalog()).filter(
      (m) =>
        (status === "all" || m.status === status) &&
        (!kind || m.outputKind === kind) &&
        (!capability || m.capabilities.includes(capability)) &&
        (!creator || m.creator?.toLowerCase() === creator) &&
        (!q || m.name.toLowerCase().includes(q) || m.id.includes(q)),
    );
    return NextResponse.json({ models, total: models.length });
  } catch (error) {
    logError("runware models: catalog unavailable", error);
    return NextResponse.json(
      { error: t.catalogUnavailable },
      { status: 502 },
    );
  }
}
