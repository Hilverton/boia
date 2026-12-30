import { NextResponse } from "next/server";

import { requireAccess, requireUser } from "@/lib/dal";
import { createImageGeneration } from "@/lib/services/image-generation";
import { getMessages } from "@/i18n/server";
import { apiRunwareGenerateMessages } from "@/i18n/messages/app-api-runware-generate";

export const maxDuration = 120;

const NO_STORE = { "Cache-Control": "private, no-store" };

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

export async function POST(request: Request) {
  const t = await getMessages(apiRunwareGenerateMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);
  const denied = await requireAccess("generate");
  if (denied) return denied;

  // Requiring JSON forces a CORS preflight for cross-site callers.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError(t.invalidGenerationData, 415);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(t.invalidGenerationData, 400);
  }

  return createImageGeneration(user.userId, body);
}
