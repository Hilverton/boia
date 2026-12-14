import { NextResponse } from "next/server";

import { requireUser } from "@/lib/dal";
import { getCatalog, getModelSchema } from "@/lib/runware/catalog";
import { estimatePrice } from "@/lib/runware/pricing";

const NO_STORE = { "Cache-Control": "private, no-store" };

/** Models shown in the help table. Ids only: every price comes from the live Runware schema. */
const FEATURED_IDS = [
  "flux-1-schnell",
  "flux-1-dev",
  "sdxl-lightning",
  "bfl-flux-2-pro",
  "google-nano-banana-pro",
  "bytedance-seedream-5-0-lite",
  "recraft-v4",
  "alibaba-wan2-6",
  "google-veo-3-1-fast",
  "klingai-video-3-0-standard",
  "bytedance-seedance-2-0-fast",
];

export interface PricingRow {
  id: string;
  name: string;
  kind: "image" | "video";
  usd: number;
  unit: string;
}

export async function GET() {
  if (!(await requireUser())) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401, headers: NO_STORE });
  }

  try {
    const catalog = await getCatalog();
    const featured = FEATURED_IDS.map((id) => catalog.find((m) => m.id === id)).filter(
      (m): m is NonNullable<typeof m> =>
        !!m && m.status === "live" && (m.outputKind === "image" || m.outputKind === "video"),
    );

    const rows = await Promise.all(
      featured.map(async (model): Promise<PricingRow | null> => {
        try {
          const price = estimatePrice((await getModelSchema(model.id)).pricing);
          if (price.kind !== "from") return null;
          return {
            id: model.id,
            name: model.name,
            kind: model.outputKind as "image" | "video",
            usd: price.usd,
            unit: price.unit,
          };
        } catch {
          return null;
        }
      }),
    );

    return NextResponse.json(
      { models: rows.filter((row): row is PricingRow => row !== null) },
      { headers: NO_STORE },
    );
  } catch (error) {
    console.error("runware pricing: unavailable", error instanceof Error ? error.message : "unknown");
    return NextResponse.json(
      { error: "Preços da Runware indisponíveis no momento." },
      { status: 502, headers: NO_STORE },
    );
  }
}
