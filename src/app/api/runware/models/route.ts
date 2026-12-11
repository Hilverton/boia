import { NextResponse, type NextRequest } from "next/server";

import { requireUser } from "@/lib/dal";
import { getCatalog } from "@/lib/runware/catalog";

const STATUSES = ["live", "deprecated", "coming-soon", "all"] as const;
const KINDS = ["image", "video", "other"] as const;

export async function GET(request: NextRequest) {
  if (!(await requireUser())) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const params = request.nextUrl.searchParams;
  const status = params.get("status") ?? "live";
  const kind = params.get("kind");
  if (!(STATUSES as readonly string[]).includes(status)) {
    return NextResponse.json({ error: "Parâmetro status inválido." }, { status: 400 });
  }
  if (kind && !(KINDS as readonly string[]).includes(kind)) {
    return NextResponse.json({ error: "Parâmetro kind inválido." }, { status: 400 });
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
    console.error("runware models: catalog unavailable", error instanceof Error ? error.message : "unknown");
    return NextResponse.json(
      { error: "Catálogo da Runware indisponível no momento." },
      { status: 502 },
    );
  }
}
