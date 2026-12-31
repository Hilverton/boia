// Conclusão do envio por link (`complete_upload`): confere o ticket e o dono, lê o provisório, valida
// os bytes e grava o upload com o id reservado. Sem I/O próprio: as portas entram por parâmetro, e
// `upload-ports.ts` as liga ao Supabase e ao R2.

import { uploadRejection } from "../../media-import-pure.ts";
import { logError } from "../../safe-log.ts";
import { isTicketReuseError, verifyUploadTicket } from "../../upload-ticket.ts";
import {
  normalizeUploadLabel,
  validateUploadBytes,
  type NewUploadInput,
  type UploadKind,
  type UploadRow,
} from "../../uploads.ts";

import { pendingUploadPath } from "./upload-pending.ts";

/** Portas do envio por link. `upload-ports.ts` liga cada uma ao Supabase ou ao R2. */
export interface UploadPorts {
  /** Upload já gravado com este id e este dono; null quando não existe. */
  findUpload(userId: string, uploadId: string): Promise<UploadRow | null>;
  /** Grava o upload; lança erro quando não consegue (409 quando o id já foi gravado). */
  saveUpload(userId: string, input: NewUploadInput): Promise<UploadRow>;
  /** URL assinada de PUT para `path`, com o tamanho exato e a validade em segundos. */
  signPending(path: string, sizeBytes: number, expiresIn: number): Promise<string>;
  /** Tamanho do provisório; null quando ele não existe. */
  headPending(path: string): Promise<number | null>;
  /** Bytes do provisório. */
  readPending(path: string): Promise<Uint8Array>;
  /** Apaga o provisório. */
  removePending(path: string): Promise<void>;
}

/** Mensagens em pt-BR devolvidas ao cliente MCP. Nunca trazem o caminho do armazenamento. */
export const COMPLETE_MESSAGES = {
  invalidTicket: "Ticket de envio inválido.",
  expired: "O ticket de envio expirou. Chame create_upload de novo.",
  notFound: "Envio não encontrado.",
  missing:
    "O arquivo ainda não chegou ao armazenamento. Rode antes o comando curl devolvido por create_upload e depois chame complete_upload de novo.",
  sizeMismatch:
    "O arquivo não tem o tamanho informado em create_upload. Ele foi descartado: rode o comando curl de novo.",
  unavailable: "Não foi possível concluir o envio. Tente de novo.",
  saveFailed: "Não foi possível salvar o arquivo.",
} as const;

export type CompleteUploadResult =
  | { ok: true; assetId: string; kind: UploadKind; label: string }
  | { ok: false; message: string };

export interface CompleteUploadInput {
  ticket: string;
  /** Dono da sessão MCP; o ticket precisa ser dele. */
  userId: string;
  /** Chave do ticket (`deriveUploadTicketKey`). */
  key: Buffer;
  /** Instante atual em segundos desde a época Unix. */
  nowS: number;
}

type Attempt<T> = { ok: true; value: T } | { ok: false };

/** Roda uma porta; a falha vira `ok: false` com o motivo no log, nunca uma exceção. */
async function attempt<T>(what: string, call: () => Promise<T>): Promise<Attempt<T>> {
  try {
    return { ok: true, value: await call() };
  } catch (error) {
    logError(`mcp complete_upload: ${what} failed`, error);
    return { ok: false };
  }
}

function succeed(row: UploadRow): CompleteUploadResult {
  return { ok: true, assetId: row.id, kind: row.kind, label: row.label };
}

function fail(message: string): CompleteUploadResult {
  return { ok: false, message };
}

/** Apaga o provisório. Falha só vai para o log: o envio já foi decidido. */
async function discard(ports: UploadPorts, path: string): Promise<void> {
  await attempt("removePending", () => ports.removePending(path));
}

async function discardAndFail(ports: UploadPorts, path: string, message: string): Promise<CompleteUploadResult> {
  await discard(ports, path);
  return fail(message);
}

export async function completeUpload(
  input: CompleteUploadInput,
  ports: UploadPorts,
): Promise<CompleteUploadResult> {
  const checked = verifyUploadTicket(input.ticket, input.key, input.nowS);
  if (!checked.ok) {
    return fail(checked.reason === "expired" ? COMPLETE_MESSAGES.expired : COMPLETE_MESSAGES.invalidTicket);
  }
  const { userId, uploadId, label, sizeBytes } = checked.payload;
  if (userId !== input.userId) return fail(COMPLETE_MESSAGES.notFound);
  const path = pendingUploadPath(userId, uploadId);

  // Já gravado por uma chamada anterior com o mesmo ticket: devolve o upload e não toca em nada.
  const existing = await attempt("findUpload", () => ports.findUpload(userId, uploadId));
  if (!existing.ok) return fail(COMPLETE_MESSAGES.unavailable);
  if (existing.value) return succeed(existing.value);

  // HEAD antes de baixar: um provisório de outro tamanho nem entra na memória.
  const size = await attempt("headPending", () => ports.headPending(path));
  if (!size.ok) return fail(COMPLETE_MESSAGES.unavailable);
  if (size.value === null) return fail(COMPLETE_MESSAGES.missing);
  if (size.value !== sizeBytes) return discardAndFail(ports, path, COMPLETE_MESSAGES.sizeMismatch);

  // Depois de baixar, confere de novo: nunca grava um arquivo pela metade.
  const bytes = await attempt("readPending", () => ports.readPending(path));
  if (!bytes.ok) return fail(COMPLETE_MESSAGES.unavailable);
  if (bytes.value.byteLength !== sizeBytes) return discardAndFail(ports, path, COMPLETE_MESSAGES.sizeMismatch);

  const checkedBytes = validateUploadBytes(bytes.value);
  if (!checkedBytes.ok) return discardAndFail(ports, path, uploadRejection(checkedBytes.reason).message);

  try {
    const row = await ports.saveUpload(userId, {
      id: uploadId,
      kind: checkedBytes.kind,
      file: checkedBytes.file,
      label: normalizeUploadLabel(label, checkedBytes.kind),
      durationSeconds: null,
    });
    await discard(ports, path);
    return succeed(row);
  } catch (error) {
    if (isTicketReuseError(error)) {
      // Outra chamada gravou este id primeiro: ela cuida do provisório; aqui só se devolve o upload.
      const raced = await attempt("findUpload after reuse", () => ports.findUpload(userId, uploadId));
      if (raced.ok && raced.value) return succeed(raced.value);
    }
    logError("mcp complete_upload: save failed", error);
    return fail(COMPLETE_MESSAGES.saveFailed);
  }
}
