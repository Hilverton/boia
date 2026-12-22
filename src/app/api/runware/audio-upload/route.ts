import { NextResponse } from "next/server";

import { requireUser } from "@/lib/dal";
import {
  MAX_AUDIO_BYTES,
  uploadAudioReferences,
  validateAudioBytes,
} from "@/lib/runware/audio-references";
import { rateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/safe-log";

const NO_STORE = { "Cache-Control": "private, no-store" };
const MAX_AUDIO_MB = MAX_AUDIO_BYTES / (1024 * 1024);

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

// One MP3 per request, as a multipart `file` field. The stored object's name, type and folder are
// all decided here: the client's file name and Content-Type never reach the path or the metadata.
export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

  const limited = rateLimit({ key: `audio-upload:${user.userId}`, limit: 30, windowMs: 60_000 });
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
    return jsonError("Arquivo de áudio ausente ou inválido.", 400);
  }
  if (!(file instanceof File)) return jsonError("Arquivo de áudio ausente ou inválido.", 400);

  // The declared size is checked before anything is read; the bytes read are checked again below,
  // because a declared size is not a promise about the content.
  if (file.size > MAX_AUDIO_BYTES) {
    return jsonError(`O áudio passa do tamanho máximo de ${MAX_AUDIO_MB} MB.`, 413);
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return jsonError("Arquivo de áudio ausente ou inválido.", 400);
  }

  const checked = validateAudioBytes(bytes);
  if (!checked.ok) {
    if (checked.reason === "empty") return jsonError("Arquivo de áudio ausente ou inválido.", 400);
    if (checked.reason === "too-large") {
      return jsonError(`O áudio passa do tamanho máximo de ${MAX_AUDIO_MB} MB.`, 413);
    }
    return jsonError("Envie um arquivo MP3.", 415);
  }

  try {
    const [path] = await uploadAudioReferences(user.userId, [checked.audio]);
    return NextResponse.json({ path }, { status: 200, headers: NO_STORE });
  } catch (error) {
    logError("runware audio-upload: upload failed", error);
    return jsonError("Não foi possível salvar o áudio.", 500);
  }
}
