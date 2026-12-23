import assert from "node:assert/strict";
import test from "node:test";

import { computeSignature, verifySignature } from "./signature.ts";

// Vetor oficial da Kiwify (docs: api-reference/webhooks/receiving, "Vetor de teste").
const OFFICIAL_TOKEN = "kiwify-token-de-teste";
const OFFICIAL_BODY =
  '{"order_id":"9b1c2d3e-0000-4000-8000-000000000001","order_status":"paid","webhook_event_type":"order_approved"}';
const OFFICIAL_SIGNATURE = "bf18f352a4f981b91dfa3f6d8742a81080ab8c86";

const bytes = (text: string) => new TextEncoder().encode(text);

test("signature: o vetor oficial da Kiwify confere", () => {
  assert.equal(
    verifySignature({
      token: OFFICIAL_TOKEN,
      rawBody: bytes(OFFICIAL_BODY),
      signature: OFFICIAL_SIGNATURE,
    }),
    true,
  );
});

test("signature: computeSignature reproduz o vetor oficial", () => {
  assert.equal(computeSignature(OFFICIAL_TOKEN, bytes(OFFICIAL_BODY)), OFFICIAL_SIGNATURE);
});

test("signature: um byte a mais no corpo invalida a assinatura", () => {
  assert.equal(
    verifySignature({
      token: OFFICIAL_TOKEN,
      rawBody: bytes(`${OFFICIAL_BODY} `),
      signature: OFFICIAL_SIGNATURE,
    }),
    false,
  );
});

test("signature: JSON reserializado (espaços a mais) não confere", () => {
  const reserialized = JSON.stringify(JSON.parse(OFFICIAL_BODY), null, 2);
  assert.equal(
    verifySignature({
      token: OFFICIAL_TOKEN,
      rawBody: bytes(reserialized),
      signature: OFFICIAL_SIGNATURE,
    }),
    false,
  );
});

test("signature: token errado não confere", () => {
  assert.equal(
    verifySignature({
      token: "outro-token",
      rawBody: bytes(OFFICIAL_BODY),
      signature: OFFICIAL_SIGNATURE,
    }),
    false,
  );
});

test("signature: token vazio, ausente ou nulo nunca valida", () => {
  // Com chave vazia o HMAC existe e qualquer um consegue calculá-lo: por isso
  // a checagem de token vem antes do cálculo.
  const emptyKeySignature = computeSignature("", bytes(OFFICIAL_BODY));
  for (const token of ["", undefined, null]) {
    assert.equal(
      verifySignature({ token, rawBody: bytes(OFFICIAL_BODY), signature: emptyKeySignature }),
      false,
    );
  }
});

test("signature: assinatura ausente, vazia ou fora do formato é recusada", () => {
  const cases = [
    null,
    undefined,
    "",
    OFFICIAL_SIGNATURE.slice(0, 39),
    `${OFFICIAL_SIGNATURE}0`,
    OFFICIAL_SIGNATURE.toUpperCase(),
    `${OFFICIAL_SIGNATURE.slice(0, 39)}g`,
  ];
  for (const signature of cases) {
    assert.equal(
      verifySignature({ token: OFFICIAL_TOKEN, rawBody: bytes(OFFICIAL_BODY), signature }),
      false,
      `aceitou ${JSON.stringify(signature)}`,
    );
  }
});
