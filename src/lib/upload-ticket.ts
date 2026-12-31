// Ticket do envio por link (`create_upload`): token assinado que liga um envio já reservado ao dono,
// ao id, ao rótulo e ao tamanho declarado, até `exp`. O arquivo não passa por aqui: vai direto ao
// armazenamento por uma URL assinada, e `complete_upload` prova a posse do ticket para gravá-lo.
// Puro: a chave entra por parâmetro, e só `deriveUploadTicketKey` a monta a partir da chave de
// serviço, sem nunca registrá-la.
//
// Formato: base64url(JSON {userId, uploadId, label, sizeBytes, exp}) + "." + HMAC-SHA256(chave, parte_1) em base64url.

import { createHmac, timingSafeEqual } from "node:crypto";

import { MAX_UPLOAD_BYTES } from "./media-import-pure.ts";
import { MAX_UPLOAD_LABEL_LENGTH } from "./uploads.ts";

export const UPLOAD_TICKET_TTL_S = 600;
const KEY_DOMAIN = "boia:mcp-upload-ticket:v1";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
// Código do Postgres para violação de chave única; 409 do Storage para objeto que já existe.
const PG_UNIQUE_VIOLATION = "23505";

export interface UploadTicketPayload {
  userId: string;
  uploadId: string;
  label: string;
  /** Tamanho exato do arquivo em bytes: o mesmo que a URL assinada leva no Content-Length. */
  sizeBytes: number;
  /** Instante de expiração, em segundos desde a época Unix. */
  exp: number;
}

export type UploadTicketCheck =
  | { ok: true; payload: UploadTicketPayload }
  | { ok: false; reason: "malformed" | "bad-signature" | "expired" };

/**
 * Deriva a chave HMAC do ticket a partir da chave de serviço. Sem valor (ausente ou vazio)
 * devolve null: quem chama falha fechado e não emite nem aceita tickets.
 */
export function deriveUploadTicketKey(serviceRoleKey: string | undefined): Buffer | null {
  if (!serviceRoleKey) return null;
  return createHmac("sha256", serviceRoleKey).update(KEY_DOMAIN).digest();
}

function signPart(encoded: string, key: Buffer): string {
  return createHmac("sha256", key).update(encoded).digest("base64url");
}

/** Emite o ticket de um payload. Quem chama garante a validade, o rótulo e o tamanho já checados. */
export function signUploadTicket(payload: UploadTicketPayload, key: Buffer): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${encoded}.${signPart(encoded, key)}`;
}

/**
 * Confere assinatura, formato e validade. A assinatura vem antes de ler o payload, e a comparação
 * usa `timingSafeEqual` depois de checar o tamanho. `nowS` é o instante atual em segundos.
 */
export function verifyUploadTicket(ticket: string, key: Buffer, nowS: number): UploadTicketCheck {
  if (typeof ticket !== "string") return { ok: false, reason: "malformed" };
  const parts = ticket.split(".");
  if (parts.length !== 2) return { ok: false, reason: "malformed" };
  const [encoded, signature] = parts;
  if (!BASE64URL_RE.test(encoded) || !BASE64URL_RE.test(signature)) {
    return { ok: false, reason: "malformed" };
  }

  const expected = Buffer.from(signPart(encoded, key), "utf8");
  const given = Buffer.from(signature, "utf8");
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return { ok: false, reason: "bad-signature" };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: "malformed" };
  }
  const data = parsed as Record<string, unknown>;
  if (typeof data.userId !== "string" || !UUID_RE.test(data.userId)) {
    return { ok: false, reason: "malformed" };
  }
  if (typeof data.uploadId !== "string" || !UUID_RE.test(data.uploadId)) {
    return { ok: false, reason: "malformed" };
  }
  if (typeof data.label !== "string" || Array.from(data.label).length > MAX_UPLOAD_LABEL_LENGTH) {
    return { ok: false, reason: "malformed" };
  }
  if (
    typeof data.sizeBytes !== "number" ||
    !Number.isSafeInteger(data.sizeBytes) ||
    data.sizeBytes < 1 ||
    data.sizeBytes > MAX_UPLOAD_BYTES
  ) {
    return { ok: false, reason: "malformed" };
  }
  if (typeof data.exp !== "number" || !Number.isSafeInteger(data.exp)) {
    return { ok: false, reason: "malformed" };
  }
  if (nowS >= data.exp) return { ok: false, reason: "expired" };

  return {
    ok: true,
    payload: {
      userId: data.userId,
      uploadId: data.uploadId,
      label: data.label,
      sizeBytes: data.sizeBytes,
      exp: data.exp,
    },
  };
}

/**
 * Diz se o erro de `createUpload` veio de um ticket já usado: chave primária repetida na tabela
 * (23505) ou objeto que já existe no Storage (status/statusCode 409). Outros erros devolvem false.
 */
export function isTicketReuseError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, status, statusCode } = error as Record<string, unknown>;
  return (
    code === PG_UNIQUE_VIOLATION || status === 409 || statusCode === "409" || statusCode === 409
  );
}

/** Comando curl que envia o arquivo à URL assinada. `<ARQUIVO>` é literal: quem usa troca pelo caminho. */
export function uploadCommand(signedUrl: string): string {
  return `curl --fail -X PUT --upload-file "<ARQUIVO>" "${signedUrl}"`;
}

/**
 * Rótulo vindo do `filename` informado ao criar o envio: sem caracteres de controle, espaços
 * colapsados, até 200 caracteres. Vazio fica vazio; o rótulo de reserva por tipo sai no envio.
 */
export function cleanUploadLabel(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const text = raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return Array.from(text).slice(0, MAX_UPLOAD_LABEL_LENGTH).join("");
}
