import { NextResponse } from "next/server";

import { requireUser } from "@/lib/dal";
import { rateLimit } from "@/lib/rate-limit";
import {
  MAX_VIDEO_BYTES,
  uploadVideoReferences,
  validateVideoBytes,
} from "@/lib/runware/video-reference-uploads";
import { logError } from "@/lib/safe-log";

const NO_STORE = { "Cache-Control": "private, no-store" };
const MAX_VIDEO_MB = MAX_VIDEO_BYTES / (1024 * 1024);

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

// One MP4 or WebM per request, as a multipart `file` field. The stored object's name, type and
// folder are decided here: client filename and Content-Type never reach Storage path or metadata.
export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

  const limited = rateLimit({ key: `video-upload:${user.userId}`, limit: 20, windowMs: 60_000 });
  if (!limited.ok) {
    return NextResponse.json(
      { error: "Muitos envios em pouco tempo. Tente novamente em instantes." },
      {
        status: 429,
        headers: { ...NO_STORE, "Retry-After": String(limited.retryAfterS) },
      },
    );
  }

  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get("file");
  } catch {
    return jsonError("Arquivo de vídeo ausente ou inválido.", 400);
  }
  if (!(file instanceof File)) return jsonError("Arquivo de vídeo ausente ou inválido.", 400);

  if (file.size > MAX_VIDEO_BYTES) {
    return jsonError(`O vídeo passa do tamanho máximo de ${MAX_VIDEO_MB} MB.`, 413);
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return jsonError("Arquivo de vídeo ausente ou inválido.", 400);
  }

  const checked = validateVideoBytes(bytes);
  if (!checked.ok) {
    if (checked.reason === "empty") return jsonError("Arquivo de vídeo ausente ou inválido.", 400);
    if (checked.reason === "too-large") {
      return jsonError(`O vídeo passa do tamanho máximo de ${MAX_VIDEO_MB} MB.`, 413);
    }
    return jsonError("Envie um vídeo MP4 ou WebM.", 415);
  }

  try {
    const [path] = await uploadVideoReferences(user.userId, [checked.video]);
    return NextResponse.json({ path }, { status: 200, headers: NO_STORE });
  } catch (error) {
    logError("runware video-upload: upload failed", error);
    return jsonError("Não foi possível salvar o vídeo.", 500);
  }
}
