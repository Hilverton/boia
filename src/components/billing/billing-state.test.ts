import assert from "node:assert/strict";
import test from "node:test";

import {
  billingDenialCode,
  billingErrorText,
  canSubscribe,
  parseBillingStatus,
  parseBillingUrl,
  showSubscriptionEntry,
  type BillingStatus,
} from "./billing-state.ts";

const OK = {
  enforced: true,
  plan: "essencial",
  late: false,
  manage: false,
  checkout: { essencial: true, completo: false },
};

const withPatch = (patch: Record<string, unknown>) => ({ ...OK, ...patch });

test("parseBillingStatus: aceita a forma completa e devolve só os campos conhecidos", () => {
  const parsed = parseBillingStatus({ ...OK, extra: "ignorado" });
  assert.deepEqual(parsed, OK);
});

test("parseBillingStatus: plano null, sem checkout e sem assinatura para gerenciar são válidos", () => {
  const empty = {
    enforced: false,
    plan: null,
    late: false,
    manage: false,
    checkout: { essencial: false, completo: false },
  };
  assert.deepEqual(parseBillingStatus(empty), empty);
});

test("parseBillingStatus: assinatura para gerenciar com planos à venda é válida", () => {
  const managed = withPatch({ plan: "completo", manage: true, checkout: { essencial: true, completo: true } });
  assert.deepEqual(parseBillingStatus(managed), managed);
});

test("parseBillingStatus: qualquer campo fora do formato rejeita a resposta inteira", () => {
  const malformed: unknown[] = [
    null,
    "texto",
    [],
    withPatch({ enforced: "on" }),
    withPatch({ late: 1 }),
    withPatch({ manage: "sim" }),
    withPatch({ manage: undefined }),
    { enforced: true, plan: null, late: false, checkout: { essencial: true, completo: false } },
    withPatch({ plan: "gratis" }),
    withPatch({ plan: "Essencial" }),
    withPatch({ plan: undefined }),
    withPatch({ checkout: null }),
    withPatch({ checkout: { essencial: true } }),
    withPatch({ checkout: { essencial: true, completo: 1 } }),
    withPatch({ checkout: { essencial: null, completo: false } }),
    // Formato antigo (link no lugar de booleano): a resposta inteira é recusada.
    withPatch({ checkout: { essencial: "https://pay.test/essencial", completo: false } }),
  ];
  for (const value of malformed) {
    assert.equal(parseBillingStatus(value), null, JSON.stringify(value));
  }
});

test("parseBillingUrl: aceita {url} com https e devolve a URL normalizada", () => {
  assert.equal(
    parseBillingUrl({ url: "https://checkout.stripe.test/c/pay/cs_test_1" }),
    "https://checkout.stripe.test/c/pay/cs_test_1",
  );
  assert.equal(parseBillingUrl({ url: "HTTPS://pay.test/x" }), "https://pay.test/x");
});

test("parseBillingUrl: link que não é https (hostil ou malformado) rejeita a resposta", () => {
  const hostile = [
    "http://pay.test/x",
    "javascript:alert(1)",
    " javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:text/html,oi",
    "ftp://pay.test/x",
    "",
    "pay.test/x",
    "//pay.test/x",
    "https://",
    "not a url",
  ];
  for (const url of hostile) {
    assert.equal(parseBillingUrl({ url }), null, url);
  }
});

test("parseBillingUrl: sem campo url string, ou fora de {url}, devolve null", () => {
  for (const value of [
    null,
    "https://pay.test/x",
    ["https://pay.test/x"],
    {},
    { url: 42 },
    { url: null },
    { link: "https://pay.test/x" },
  ]) {
    assert.equal(parseBillingUrl(value), null, JSON.stringify(value));
  }
});

test("billingDenialCode: só os três códigos de plano; billing_unavailable e outros ficam de fora", () => {
  assert.equal(billingDenialCode({ code: "subscription_required" }), "subscription_required");
  assert.equal(billingDenialCode({ code: "plan_required" }), "plan_required");
  assert.equal(billingDenialCode({ code: "plan_limit" }), "plan_limit");
  for (const data of [
    { code: "billing_unavailable" },
    { code: "PLAN_LIMIT" },
    { code: " plan_limit" },
    { code: 402 },
    { error: "sem código" },
    null,
    "plan_limit",
  ]) {
    assert.equal(billingDenialCode(data), null, JSON.stringify(data));
  }
});

test("billingErrorText: usa data.error quando é texto não vazio, senão o reserva", () => {
  assert.equal(billingErrorText({ error: "Assine um plano." }, "reserva"), "Assine um plano.");
  assert.equal(billingErrorText({ error: "   " }, "reserva"), "reserva");
  assert.equal(billingErrorText({ error: 500 }, "reserva"), "reserva");
  assert.equal(billingErrorText({}, "reserva"), "reserva");
  assert.equal(billingErrorText(null, "reserva"), "reserva");
});

test("showSubscriptionEntry: aparece com cobrança ligada, plano à venda ou assinatura para gerenciar", () => {
  const status = (enforced: boolean, essencial: boolean, completo: boolean, manage = false): BillingStatus => ({
    enforced,
    plan: null,
    late: false,
    manage,
    checkout: { essencial, completo },
  });
  assert.equal(showSubscriptionEntry(status(false, false, false)), false);
  assert.equal(showSubscriptionEntry(status(false, true, false)), true);
  assert.equal(showSubscriptionEntry(status(false, false, true)), true);
  assert.equal(showSubscriptionEntry(status(true, false, false)), true);
  assert.equal(showSubscriptionEntry(status(false, false, false, true)), true);
  assert.equal(showSubscriptionEntry(null), false);
});

test("canSubscribe: só sem assinatura para gerenciar, em plano à venda e que não é o atual", () => {
  const base: BillingStatus = {
    enforced: true,
    plan: null,
    late: false,
    manage: false,
    checkout: { essencial: true, completo: true },
  };
  assert.equal(canSubscribe(base, "essencial"), true);
  assert.equal(canSubscribe(base, "completo"), true);
  assert.equal(canSubscribe({ ...base, plan: "essencial" }, "essencial"), false);
  assert.equal(canSubscribe({ ...base, plan: "essencial" }, "completo"), true);
  assert.equal(canSubscribe({ ...base, plan: "completo" }, "essencial"), false);
  assert.equal(canSubscribe({ ...base, checkout: { essencial: false, completo: true } }, "essencial"), false);
  assert.equal(canSubscribe({ ...base, manage: true, plan: "essencial" }, "completo"), false);
  assert.equal(canSubscribe({ ...base, manage: true }, "essencial"), false);
});
