import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

import { MAX_UPLOAD_BYTES } from "./media-import-pure.ts";
import {
  cleanUploadLabel,
  deriveUploadTicketKey,
  isTicketReuseError,
  signUploadTicket,
  UPLOAD_TICKET_TTL_S,
  uploadCommand,
  verifyUploadTicket,
  type UploadTicketPayload,
} from "./upload-ticket.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const UPLOAD = "22222222-2222-4222-8222-222222222222";
const NOW = 1_800_000_000;
const KEY_A = deriveUploadTicketKey("service-role-key-for-tests-A")!;
const KEY_B = deriveUploadTicketKey("service-role-key-for-tests-B")!;

function payload(overrides: Partial<UploadTicketPayload> = {}): UploadTicketPayload {
  return {
    userId: USER,
    uploadId: UPLOAD,
    label: "foto.png",
    sizeBytes: 2048,
    exp: NOW + UPLOAD_TICKET_TTL_S,
    ...overrides,
  };
}

/** Assina um texto JSON qualquer com a chave dada, para montar tickets com payload hostil. */
function signRaw(json: string, key: Buffer): string {
  const encoded = Buffer.from(json, "utf8").toString("base64url");
  return `${encoded}.${createHmac("sha256", key).update(encoded).digest("base64url")}`;
}

test("deriveUploadTicketKey sem chave (ausente ou vazia) falha fechado com null", () => {
  assert.equal(deriveUploadTicketKey(undefined), null);
  assert.equal(deriveUploadTicketKey(""), null);
});

test("deriveUploadTicketKey segue a fórmula HMAC com o domínio fixo e muda com a chave", () => {
  const expected = createHmac("sha256", "service-role-key-for-tests-A")
    .update("boia:mcp-upload-ticket:v1")
    .digest();
  assert.deepEqual(KEY_A, expected);
  assert.notDeepEqual(KEY_A, KEY_B);
});

test("ticket válido: ida e volta devolve o mesmo payload, tamanho incluído", () => {
  const ticket = signUploadTicket(payload(), KEY_A);
  assert.deepEqual(verifyUploadTicket(ticket, KEY_A, NOW), { ok: true, payload: payload() });
});

test("ticket com a parte do payload adulterada é recusado por assinatura", () => {
  const ticket = signUploadTicket(payload(), KEY_A);
  const [encoded, signature] = ticket.split(".");
  const forged = Buffer.from(
    JSON.stringify(payload({ userId: "33333333-3333-4333-8333-333333333333" })),
    "utf8",
  ).toString("base64url");
  assert.equal(verifyUploadTicket(`${forged}.${signature}`, KEY_A, NOW).ok, false);
  assert.deepEqual(verifyUploadTicket(`${forged}.${signature}`, KEY_A, NOW), {
    ok: false,
    reason: "bad-signature",
  });
  const otherLast = signature.endsWith("A") ? "B" : "A";
  assert.deepEqual(verifyUploadTicket(`${encoded}.${signature.slice(0, -1)}${otherLast}`, KEY_A, NOW), {
    ok: false,
    reason: "bad-signature",
  });
});

test("tamanho declarado adulterado no payload é recusado por assinatura", () => {
  const ticket = signUploadTicket(payload({ sizeBytes: 2048 }), KEY_A);
  const [, signature] = ticket.split(".");
  const forged = Buffer.from(JSON.stringify(payload({ sizeBytes: 1 })), "utf8").toString("base64url");
  assert.deepEqual(verifyUploadTicket(`${forged}.${signature}`, KEY_A, NOW), {
    ok: false,
    reason: "bad-signature",
  });
});

test("ticket com assinatura de tamanho errado ou trocada é recusado", () => {
  const ticket = signUploadTicket(payload(), KEY_A);
  const [encoded] = ticket.split(".");
  assert.deepEqual(verifyUploadTicket(`${encoded}.abc`, KEY_A, NOW), {
    ok: false,
    reason: "bad-signature",
  });
  assert.deepEqual(verifyUploadTicket(`${encoded}.`, KEY_A, NOW), {
    ok: false,
    reason: "malformed",
  });
});

test("ticket assinado com outra chave é recusado", () => {
  const ticket = signUploadTicket(payload(), KEY_B);
  assert.deepEqual(verifyUploadTicket(ticket, KEY_A, NOW), { ok: false, reason: "bad-signature" });
});

test("ticket expirado é recusado; um segundo antes do exp ainda vale", () => {
  const ticket = signUploadTicket(payload({ exp: NOW + UPLOAD_TICKET_TTL_S }), KEY_A);
  assert.equal(verifyUploadTicket(ticket, KEY_A, NOW + UPLOAD_TICKET_TTL_S - 1).ok, true);
  assert.deepEqual(verifyUploadTicket(ticket, KEY_A, NOW + UPLOAD_TICKET_TTL_S), {
    ok: false,
    reason: "expired",
  });
  assert.deepEqual(verifyUploadTicket(ticket, KEY_A, NOW + 3600), { ok: false, reason: "expired" });
});

test("formato inválido é recusado antes de qualquer leitura do payload", () => {
  const hostile = [
    "",
    "abc",
    "a.b.c",
    "....",
    "!!.!!",
    "eyJ=.sig",
    "payload.with spaces",
    "x.y.",
    ".sig",
  ];
  for (const ticket of hostile) {
    assert.deepEqual(verifyUploadTicket(ticket, KEY_A, NOW), { ok: false, reason: "malformed" }, ticket);
  }
});

test("payload malformado com assinatura válida é recusado como malformado", () => {
  const cases: Record<string, unknown>[] = [
    { userId: "not-a-uuid", uploadId: UPLOAD, label: "a", sizeBytes: 10, exp: NOW + 60 },
    { userId: USER, uploadId: "nope", label: "a", sizeBytes: 10, exp: NOW + 60 },
    { userId: USER, uploadId: UPLOAD, label: 42, sizeBytes: 10, exp: NOW + 60 },
    { userId: USER, uploadId: UPLOAD, label: "x".repeat(201), sizeBytes: 10, exp: NOW + 60 },
    { userId: USER, uploadId: UPLOAD, label: "a", sizeBytes: 10, exp: "1800000060" },
    { userId: USER, uploadId: UPLOAD, label: "a", sizeBytes: 10, exp: 1.5 },
    { userId: USER, uploadId: UPLOAD, label: "a", sizeBytes: 10 },
    { userId: USER, uploadId: UPLOAD, label: "a", exp: NOW + 60 },
  ];
  for (const body of cases) {
    const ticket = signRaw(JSON.stringify(body), KEY_A);
    assert.deepEqual(verifyUploadTicket(ticket, KEY_A, NOW), { ok: false, reason: "malformed" }, JSON.stringify(body));
  }
});

test("sizeBytes fora de 1 até o limite, ou que não é inteiro, é malformado", () => {
  const sizes: unknown[] = [0, -1, 1.5, MAX_UPLOAD_BYTES + 1, "10", null, Number.NaN, Number.MAX_SAFE_INTEGER + 2];
  for (const sizeBytes of sizes) {
    const ticket = signRaw(JSON.stringify({ userId: USER, uploadId: UPLOAD, label: "a", sizeBytes, exp: NOW + 60 }), KEY_A);
    assert.deepEqual(verifyUploadTicket(ticket, KEY_A, NOW), { ok: false, reason: "malformed" }, String(sizeBytes));
  }
  for (const sizeBytes of [1, MAX_UPLOAD_BYTES]) {
    const ticket = signUploadTicket(payload({ sizeBytes }), KEY_A);
    assert.equal(verifyUploadTicket(ticket, KEY_A, NOW).ok, true, String(sizeBytes));
  }
});

test("JSON que não é objeto, ou não é JSON, com assinatura válida é malformado", () => {
  for (const text of ["[]", "null", "42", '"texto"', "{nao-json", ""]) {
    assert.deepEqual(
      verifyUploadTicket(signRaw(text, KEY_A), KEY_A, NOW),
      { ok: false, reason: "malformed" },
      text,
    );
  }
});

test("label com 200 caracteres ainda é aceito; campos extras são descartados", () => {
  const label = "á".repeat(200);
  const ticket = signRaw(
    JSON.stringify({ userId: USER, uploadId: UPLOAD, label, sizeBytes: 77, exp: NOW + 60, extra: "x" }),
    KEY_A,
  );
  const checked = verifyUploadTicket(ticket, KEY_A, NOW);
  assert.equal(checked.ok, true);
  if (checked.ok) {
    assert.deepEqual(checked.payload, { userId: USER, uploadId: UPLOAD, label, sizeBytes: 77, exp: NOW + 60 });
  }
});

test("isTicketReuseError reconhece chave repetida e objeto já existente", () => {
  assert.equal(isTicketReuseError({ code: "23505", message: "duplicate key" }), true);
  assert.equal(isTicketReuseError({ status: 409, message: "The resource already exists" }), true);
  assert.equal(isTicketReuseError({ status: 400, statusCode: "409", message: "The resource already exists" }), true);
  assert.equal(isTicketReuseError({ statusCode: 409 }), true);
});

test("isTicketReuseError não confunde outros erros com reuso", () => {
  assert.equal(isTicketReuseError(null), false);
  assert.equal(isTicketReuseError("23505"), false);
  assert.equal(isTicketReuseError(new Error("boom")), false);
  assert.equal(isTicketReuseError({ code: "42P01" }), false);
  assert.equal(isTicketReuseError({ status: 404, statusCode: "404" }), false);
  assert.equal(isTicketReuseError({ status: 500, statusCode: "500" }), false);
});

test("uploadCommand monta o curl com <ARQUIVO> literal e a URL assinada entre aspas", () => {
  const signed = "https://acc.r2.cloudflarestorage.com/palette/uploads/pending/u/i?X-Amz-SignedHeaders=content-length%3Bhost&X-Amz-Signature=abc";
  assert.equal(
    uploadCommand(signed),
    `curl --fail -X PUT --upload-file "<ARQUIVO>" "${signed}"`,
  );
});

test("cleanUploadLabel tira controles, colapsa espaços, corta em 200 e não inventa fallback", () => {
  assert.equal(cleanUploadLabel("  relatório\n\t final.png "), "relatório final.png");
  assert.equal(cleanUploadLabel(""), "");
  assert.equal(cleanUploadLabel(undefined), "");
  assert.equal(cleanUploadLabel(42), "");
  assert.equal(cleanUploadLabel("a\u0000b\u007fc"), "a b c");
  assert.equal(cleanUploadLabel("x".repeat(300)).length, 200);
});
