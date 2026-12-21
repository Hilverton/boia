import { NextResponse } from "next/server";

import { requireUser } from "@/lib/dal";
import { rateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/safe-log";
import {
  createUpload,
  listUploads,
  normalizeUploadLabel,
  parseUploadDuration,
  signUploadRow,
  toUploadItem,
  validateUploadBytes,
} from "@/lib/uploads";
import { MAX_VIDEO_BYTES } from "@/lib/runware/video-reference-uploads";

const NO_STORE = { "Cache-Control": "private, no-store" };

const REASON_MESSAGES: Record<
  "empty" | "image-too-large" | "video-too-large" | "audio-too-large" | "unsupported",
  { message: string; status: number }
> = {
  empty: { message: "Arquivo inválido.", status: 400 },
  "image-too-large": { message: "A imagem passa do limite de 5 MB.", status: 413 },
  "video-too-large": { message: "O vídeo passa do limite de 25 MB.", status: 413 },
  "audio-too-large": { message: "O áudio passa do limite de 4 MB.", status: 413 },
  unsupported: {
    message: "Envie uma imagem PNG/JPEG/WebP, um vídeo MP4/WebM ou um áudio MP3.",
    status: 415,
  },
};

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

export async function GET() {
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

  try {
    const uploads = await listUploads(user.userId);
    return NextResponse.json({ uploads }, { headers: NO_STORE });
  } catch (error) {
    logError("uploads: list failed", error);
    return jsonError("Não foi possível carregar os uploads.", 500);
  }
}

// One image, video or MP3 per request, as multipart `file`. The stored path, MIME and extension
// are decided from the bytes; the client filename is only used as the display label.
export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

  const limited = rateLimit({ key: `uploads:${user.userId}`, limit: 60, windowMs: 60_000 });
  if (!limited.ok) {
    return NextResponse.json(
      { error: "Muitos envios em pouco tempo. Tente novamente em instantes." },
      {
        status: 429,
        headers: { ...NO_STORE, "Retry-After": String(limited.retryAfterS) },
      },
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("Arquivo ausente ou inválido.", 400);
  }

  const file = form.get("file");
  if (!(file instanceof File)) return jsonError("Arquivo ausente ou inválido.", 400);
  if (file.size > MAX_VIDEO_BYTES) {
    return jsonError("O arquivo passa do tamanho máximo de 25 MB.", 413);
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return jsonError("Arquivo ausente ou inválido.", 400);
  }

  const checked = validateUploadBytes(bytes);
  if (!checked.ok) {
    const mapped = REASON_MESSAGES[checked.reason];
    return jsonError(mapped.message, mapped.status);
  }

  const label = normalizeUploadLabel(form.get("label"), checked.kind);
  const durationSeconds = parseUploadDuration(form.get("durationSeconds"));

  try {
    const row = await createUpload(user.userId, {
      kind: checked.kind,
      file: checked.file,
      label,
      durationSeconds,
    });
    const url = await signUploadRow(user.userId, row);
    return NextResponse.json(
      { upload: toUploadItem(row, url) },
      { status: 201, headers: NO_STORE },
    );
  } catch (error) {
    logError("uploads: create failed", error);
    return jsonError("Não foi possível salvar o arquivo.", 500);
  }
}
