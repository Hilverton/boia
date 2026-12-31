import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { uploadRejection } from "../../media-import-pure.ts";
import { deriveUploadTicketKey, signUploadTicket, UPLOAD_TICKET_TTL_S, type UploadTicketPayload } from "../../upload-ticket.ts";
import { normalizeUploadLabel, type UploadRow } from "../../uploads.ts";

import { completeUpload, COMPLETE_MESSAGES, type CompleteUploadInput } from "./upload-complete.ts";
import { pendingUploadPath } from "./upload-pending.ts";
import { FakeUploadPorts, pngBytes, textBytes } from "./upload-test-ports.ts";

const KEY = deriveUploadTicketKey("service-role-key-for-tests-A")!;
const OTHER_KEY = deriveUploadTicketKey("service-role-key-for-tests-B")!;
const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "99999999-9999-4999-8999-999999999999";
const UPLOAD = "22222222-2222-4222-8222-222222222222";
const PENDING = pendingUploadPath(USER, UPLOAD);
const NOW = 1_800_000_000;
const SIZE = 64;
const MIB = 1024 * 1024;

function ticketOf(overrides: Partial<UploadTicketPayload> = {}, key = KEY): string {
  return signUploadTicket(
    { userId: USER, uploadId: UPLOAD, label: "foto.png", sizeBytes: SIZE, exp: NOW + UPLOAD_TICKET_TTL_S, ...overrides },
    key,
  );
}

function input(ticket: string, overrides: Partial<CompleteUploadInput> = {}): CompleteUploadInput {
  return { ticket, userId: USER, key: KEY, nowS: NOW, ...overrides };
}

/** Portas com o provisório já chegado ao armazenamento, com os bytes dados. */
function arrived(bytes: Uint8Array = pngBytes(SIZE)): FakeUploadPorts {
  const ports = new FakeUploadPorts();
  ports.objects.set(PENDING, bytes);
  return ports;
}

/** Roda `fn` sem imprimir as linhas que `logError` escreve nos casos de falha. */
async function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const spy = mock.method(console, "error", () => {});
  try {
    return await fn();
  } finally {
    spy.mock.restore();
  }
}

test("ida e volta: o provisório vira upload com o id do ticket, o dono e o rótulo, e é apagado", async () => {
  const ports = arrived();
  const result = await completeUpload(input(ticketOf()), ports);
  assert.deepEqual(result, { ok: true, assetId: UPLOAD, kind: "image", label: "foto.png" });
  assert.equal(ports.rows.get(UPLOAD)?.owner_id, USER);
  assert.equal(ports.objects.has(PENDING), false);
  // A chave lida e apagada sai do userId e do uploadId do ticket, não de nada que o cliente mandou.
  assert.deepEqual(ports.calls, [
    `findUpload ${UPLOAD}`,
    `headPending ${PENDING}`,
    `readPending ${PENDING}`,
    `saveUpload ${UPLOAD}`,
    `removePending ${PENDING}`,
  ]);
});

test("a chave do provisório é pending/<userId>/<uploadId>, sob um prefixo que nenhum usuário usa", () => {
  // Pinado em texto: os testes acima leem a chave pela mesma função, então sozinhos não a fixariam.
  assert.equal(PENDING, `pending/${USER}/${UPLOAD}`);
  assert.equal(PENDING.startsWith(`${USER}/`), false);
  assert.notEqual(pendingUploadPath(OTHER, UPLOAD), PENDING);
  assert.notEqual(pendingUploadPath(USER, "33333333-3333-4333-8333-333333333333"), PENDING);
});

test("rótulo vazio no ticket cai no nome padrão do tipo, como no envio pela web", async () => {
  const result = await completeUpload(input(ticketOf({ label: "" })), arrived());
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.label, normalizeUploadLabel("", "image"));
});

test("ticket de outro usuário: 'Envio não encontrado.' e nenhuma porta é chamada", async () => {
  const ports = arrived();
  const result = await completeUpload(input(ticketOf({ userId: OTHER })), ports);
  assert.deepEqual(result, { ok: false, message: COMPLETE_MESSAGES.notFound });
  assert.deepEqual(ports.calls, []);
});

test("ticket expirado: recusado como expirado, sem nenhuma porta", async () => {
  const ports = arrived();
  const result = await completeUpload(input(ticketOf({ exp: NOW })), ports);
  assert.deepEqual(result, { ok: false, message: COMPLETE_MESSAGES.expired });
  assert.deepEqual(ports.calls, []);
});

test("ticket adulterado, assinado com outra chave ou sem formato: 'Ticket de envio inválido.', sem porta", async () => {
  const [, signature] = ticketOf().split(".");
  const forged = Buffer.from(
    JSON.stringify({ userId: USER, uploadId: UPLOAD, label: "foto.png", sizeBytes: 1, exp: NOW + 600 }),
    "utf8",
  ).toString("base64url");
  const bad = [`${forged}.${signature}`, ticketOf({}, OTHER_KEY), "lixo", ticketOf({ sizeBytes: 26 * MIB })];
  for (const ticket of bad) {
    const ports = arrived();
    const result = await completeUpload(input(ticket), ports);
    assert.deepEqual(result, { ok: false, message: COMPLETE_MESSAGES.invalidTicket }, ticket.slice(0, 20));
    assert.deepEqual(ports.calls, [], ticket.slice(0, 20));
  }
});

test("objeto ausente: pede o curl antes, sem gravar nem apagar nada", async () => {
  const ports = new FakeUploadPorts();
  const result = await completeUpload(input(ticketOf()), ports);
  assert.deepEqual(result, { ok: false, message: COMPLETE_MESSAGES.missing });
  assert.match(COMPLETE_MESSAGES.missing, /curl/);
  assert.match(COMPLETE_MESSAGES.missing, /create_upload/);
  assert.deepEqual(ports.calls, [`findUpload ${UPLOAD}`, `headPending ${PENDING}`]);
  assert.equal(ports.rows.size, 0);
});

test("tamanho diferente do declarado: recusado pelo HEAD antes de baixar, o provisório é descartado e nada é gravado", async () => {
  const ports = arrived(pngBytes(SIZE + 1));
  const result = await completeUpload(input(ticketOf()), ports);
  assert.deepEqual(result, { ok: false, message: COMPLETE_MESSAGES.sizeMismatch });
  assert.equal(ports.objects.has(PENDING), false);
  assert.equal(ports.rows.size, 0);
  assert.equal(ports.calls.some((call) => call.startsWith("readPending")), false, "não baixou");
});

test("tamanho diferente só depois da leitura: também é recusado e descartado", async () => {
  // O HEAD diz o tamanho certo, mas o que chega ao baixar tem outro tamanho: nunca se grava pela metade.
  const ports = arrived(pngBytes(SIZE - 1));
  ports.headPending = async (path: string) => {
    ports.calls.push(`headPending ${path}`);
    return SIZE;
  };
  const result = await completeUpload(input(ticketOf()), ports);
  assert.deepEqual(result, { ok: false, message: COMPLETE_MESSAGES.sizeMismatch });
  assert.equal(ports.objects.has(PENDING), false);
  assert.equal(ports.rows.size, 0);
});

test("conteúdo que não é mídia, com o tamanho certo: recusado com a mensagem de tipo, provisório descartado", async () => {
  const ports = arrived(textBytes(SIZE));
  const result = await completeUpload(input(ticketOf()), ports);
  assert.deepEqual(result, { ok: false, message: uploadRejection("unsupported").message });
  assert.equal(ports.objects.has(PENDING), false);
  assert.equal(ports.rows.size, 0);
});

test("imagem acima do limite de 5 MB, com o tamanho declarado: recusada com a mensagem de tamanho", async () => {
  const size = 6 * MIB;
  const ports = arrived(pngBytes(size));
  const result = await completeUpload(input(ticketOf({ sizeBytes: size })), ports);
  assert.deepEqual(result, { ok: false, message: uploadRejection("image-too-large").message });
  assert.equal(ports.objects.has(PENDING), false);
  assert.equal(ports.rows.size, 0);
});

test("segunda chamada com o mesmo ticket: devolve o upload já gravado, sem gravar outro e sem apagar nada", async () => {
  const ports = arrived();
  const first = await completeUpload(input(ticketOf()), ports);
  ports.calls.length = 0;
  const second = await completeUpload(input(ticketOf()), ports);
  assert.deepEqual(second, first);
  assert.deepEqual(ports.calls, [`findUpload ${UPLOAD}`]);
  assert.equal(ports.rows.size, 1);
});

test("segunda chamada depois de um novo curl no mesmo provisório: ainda devolve o upload e não grava outro", async () => {
  const ports = arrived();
  const first = await completeUpload(input(ticketOf()), ports);
  ports.objects.set(PENDING, pngBytes(SIZE));
  ports.calls.length = 0;
  const second = await completeUpload(input(ticketOf()), ports);
  assert.deepEqual(second, first);
  assert.equal(ports.calls.some((call) => call.startsWith("saveUpload")), false);
  assert.equal(ports.rows.size, 1);
});

test("corrida: outra chamada gravou o mesmo id entre a consulta e a gravação: devolve esse upload, sem apagar o provisório", async () => {
  const ports = arrived();
  const raced: UploadRow = {
    id: UPLOAD,
    owner_id: USER,
    kind: "image",
    label: "foto.png",
    storage_path: `${USER}/${UPLOAD}.png`,
    mime_type: "image/png",
    size_bytes: SIZE,
    duration_seconds: null,
    created_at: "2026-12-30T00:00:00.000Z",
  };
  ports.racingRow = raced;
  const result = await completeUpload(input(ticketOf()), ports);
  assert.deepEqual(result, { ok: true, assetId: UPLOAD, kind: "image", label: "foto.png" });
  assert.equal(ports.rows.size, 1);
  assert.equal(ports.calls.includes(`removePending ${PENDING}`), false, "quem gravou primeiro apaga o provisório");
});

test("falha ao gravar que não é reuso: 'Não foi possível salvar o arquivo.' e o provisório fica para nova tentativa", async () => {
  const ports = arrived();
  ports.failures.set("saveUpload", new Error("insert failed"));
  const result = await quiet(() => completeUpload(input(ticketOf()), ports));
  assert.deepEqual(result, { ok: false, message: COMPLETE_MESSAGES.saveFailed });
  assert.equal(ports.objects.has(PENDING), true);
  assert.equal(ports.rows.size, 0);
});

test("falha ao consultar o banco: mensagem genérica, sem ler nem gravar nada", async () => {
  const ports = arrived();
  ports.failures.set("findUpload", new Error("db down"));
  const result = await quiet(() => completeUpload(input(ticketOf()), ports));
  assert.deepEqual(result, { ok: false, message: COMPLETE_MESSAGES.unavailable });
  assert.deepEqual(ports.calls, [`findUpload ${UPLOAD}`]);
});

test("falha ao ler o HEAD ou os bytes: mensagem genérica, provisório mantido", async () => {
  for (const failing of ["headPending", "readPending"]) {
    const ports = arrived();
    ports.failures.set(failing, new Error("storage down"));
    const result = await quiet(() => completeUpload(input(ticketOf()), ports));
    assert.deepEqual(result, { ok: false, message: COMPLETE_MESSAGES.unavailable }, failing);
    assert.equal(ports.objects.has(PENDING), true, failing);
    assert.equal(ports.rows.size, 0, failing);
  }
});

test("apagar o provisório falha depois de gravar: o envio continua válido", async () => {
  const ports = arrived();
  ports.failures.set("removePending", new Error("r2 down"));
  const result = await quiet(() => completeUpload(input(ticketOf()), ports));
  assert.deepEqual(result, { ok: true, assetId: UPLOAD, kind: "image", label: "foto.png" });
  assert.equal(ports.rows.size, 1);
});
