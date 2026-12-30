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
import { getLocale, getMessages } from "@/i18n/server";
import { apiUploadsMessages } from "@/i18n/messages/app-api-uploads";

const NO_STORE = { "Cache-Control": "private, no-store" };

type UploadReason = "empty" | "image-too-large" | "video-too-large" | "audio-too-large" | "unsupported";

/** The message and status of each refused upload, in the request's language. */
function reasonMessages(
  t: (typeof apiUploadsMessages)["pt-BR"],
): Record<UploadReason, { message: string; status: number }> {
  return {
    empty: { message: t.reasonEmpty, status: 400 },
    "image-too-large": { message: t.reasonImageTooLarge, status: 413 },
    "video-too-large": { message: t.reasonVideoTooLarge, status: 413 },
    "audio-too-large": { message: t.reasonAudioTooLarge, status: 413 },
    unsupported: { message: t.reasonUnsupported, status: 415 },
  };
}

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

export async function GET() {
  const t = await getMessages(apiUploadsMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  try {
    const uploads = await listUploads(user.userId);
    return NextResponse.json({ uploads }, { headers: NO_STORE });
  } catch (error) {
    logError("uploads: list failed", error);
    return jsonError(t.listFailed, 500);
  }
}

// One image, video or MP3 per request, as multipart `file`. The stored path, MIME and extension
// are decided from the bytes; the client filename is only used as the display label.
export async function POST(request: Request) {
  const t = await getMessages(apiUploadsMessages);
  const locale = await getLocale();
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  const limited = rateLimit({ key: `uploads:${user.userId}`, limit: 60, windowMs: 60_000 });
  if (!limited.ok) {
    return NextResponse.json(
      { error: t.rateLimited },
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
    return jsonError(t.fileMissing, 400);
  }

  const file = form.get("file");
  if (!(file instanceof File)) return jsonError(t.fileMissing, 400);
  if (file.size > MAX_VIDEO_BYTES) {
    return jsonError(t.fileTooLarge, 413);
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return jsonError(t.fileMissing, 400);
  }

  const checked = validateUploadBytes(bytes);
  if (!checked.ok) {
    const mapped = reasonMessages(t)[checked.reason];
    return jsonError(mapped.message, mapped.status);
  }

  const label = normalizeUploadLabel(form.get("label"), checked.kind, locale);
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
    return jsonError(t.saveFailed, 500);
  }
}
