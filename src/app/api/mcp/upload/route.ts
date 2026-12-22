import { NextResponse } from "next/server";

import { declaredTooLarge, MAX_UPLOAD_BYTES, uploadRejection } from "@/lib/media-import-pure";
import { readLimited } from "@/lib/media-storage";
import { rateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/safe-log";
import { createUpload, normalizeUploadLabel, validateUploadBytes } from "@/lib/uploads";
import {
  deriveUploadTicketKey,
  isTicketReuseError,
  verifyUploadTicket,
} from "@/lib/upload-ticket";

// Envio por link: quem chama é um cliente MCP que não tem sessão. A autorização é o próprio ticket
// (HMAC com a chave de serviço, validade curta, id reservado). Não há bearer nem cookie aqui.
const NO_STORE = { "Cache-Control": "private, no-store" };
const TOO_LARGE_MESSAGE = "O arquivo passa do tamanho máximo de 25 MB.";

function jsonError(error: string, status: number, headers: HeadersInit = {}) {
  return NextResponse.json({ error }, { status, headers: { ...NO_STORE, ...headers } });
}

// Uso único: o id do ticket é a chave primária do upload. Um segundo PUT com o mesmo ticket
// falha ao gravar (409) e não toca no arquivo do primeiro; ver `createUpload` e `isTicketReuseError`.
export async function PUT(request: Request) {
  const ticket = new URL(request.url).searchParams.get("ticket") ?? "";

  const key = deriveUploadTicketKey(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!key) {
    logError("mcp upload: ticket key unavailable", new Error("chave de ticket ausente"));
    return jsonError("Envio indisponível no momento.", 503);
  }

  const checked = verifyUploadTicket(ticket, key, Math.floor(Date.now() / 1000));
  if (!checked.ok) return jsonError("Link de envio inválido ou expirado.", 401);
  const { userId, uploadId, label } = checked.payload;

  const limited = rateLimit({ key: `mcp-upload:${userId}`, limit: 20, windowMs: 60_000 });
  if (!limited.ok) {
    return jsonError("Muitos envios em pouco tempo. Tente novamente em instantes.", 429, {
      "Retry-After": String(limited.retryAfterS),
    });
  }

  if (request.body === null) return jsonError("Arquivo ausente.", 400);
  if (declaredTooLarge(request.headers.get("content-length"), MAX_UPLOAD_BYTES)) {
    return jsonError(TOO_LARGE_MESSAGE, 413);
  }
  // readLimited lê um Response; o corpo cru do request entra como o corpo dele. Para no teto.
  const bytes = await readLimited(new Response(request.body), MAX_UPLOAD_BYTES);
  if (bytes === null) return jsonError(TOO_LARGE_MESSAGE, 413);
  // Um corpo cortado no caminho ainda passa na checagem de assinatura: nunca salve pela metade.
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) !== bytes.byteLength) {
    return jsonError("Envio incompleto. Tente novamente.", 400);
  }

  const verdict = validateUploadBytes(bytes);
  if (!verdict.ok) {
    const rejected = uploadRejection(verdict.reason);
    return jsonError(rejected.message, rejected.status);
  }

  try {
    const row = await createUpload(userId, {
      id: uploadId,
      kind: verdict.kind,
      file: verdict.file,
      label: normalizeUploadLabel(label, verdict.kind),
      durationSeconds: null,
    });
    return NextResponse.json(
      { assetId: row.id, kind: row.kind, label: row.label },
      { status: 201, headers: NO_STORE },
    );
  } catch (error) {
    if (isTicketReuseError(error)) {
      return jsonError("Este link de envio já foi usado.", 409);
    }
    logError("mcp upload: create failed", error);
    return jsonError("Não foi possível salvar o arquivo.", 500);
  }
}
