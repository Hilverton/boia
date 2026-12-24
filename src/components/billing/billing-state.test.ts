import assert from "node:assert/strict";
import test from "node:test";

import {
  billingDenialCode,
  billingErrorText,
  parseBillingStatus,
  showSubscriptionEntry,
  type BillingStatus,
} from "./billing-state.ts";

const OK = {
  enforced: true,
  plan: "essencial",
  late: false,
  checkout: { essencial: "https://pay.test/essencial?sck=u", completo: null, teste: null },
};

const withPatch = (patch: Record<string, unknown>) => ({ ...OK, ...patch });

test("parseBillingStatus: aceita a forma completa e devolve só os campos conhecidos", () => {
  const parsed = parseBillingStatus({ ...OK, extra: "ignorado" });
  assert.deepEqual(parsed, OK);
});

test("parseBillingStatus: plano null e links ausentes são válidos", () => {
  assert.deepEqual(
    parseBillingStatus({ enforced: false, plan: null, late: false, checkout: { essencial: null, completo: null } }),
    { enforced: false, plan: null, late: false, checkout: { essencial: null, completo: null, teste: null } },
  );
});

test("parseBillingStatus: checkout.teste ausente conta como null; presente e https é mantido", () => {
  // Resposta antiga, sem a chave teste: continua válida.
  const absent = parseBillingStatus(withPatch({ checkout: { essencial: null, completo: null } }));
  assert.equal(absent?.checkout.teste, null);
  const link = "https://pay.test/teste?sck=u";
  assert.deepEqual(
    parseBillingStatus(withPatch({ checkout: { ...OK.checkout, teste: link } }))?.checkout,
    { essencial: OK.checkout.essencial, completo: null, teste: link },
  );
});

test("parseBillingStatus: qualquer campo fora do formato rejeita a resposta inteira", () => {
  const malformed: unknown[] = [
    null,
    "texto",
    [],
    withPatch({ enforced: "on" }),
    withPatch({ late: 1 }),
    withPatch({ plan: "gratis" }),
    withPatch({ plan: "Essencial" }),
    withPatch({ plan: "teste" }),
    withPatch({ plan: undefined }),
    { enforced: true, plan: null, late: false },
    withPatch({ checkout: null }),
    withPatch({ checkout: { essencial: null } }),
    withPatch({ checkout: { essencial: null, completo: 42 } }),
    withPatch({ checkout: { essencial: null, completo: null, teste: 42 } }),
    withPatch({ checkout: { essencial: null, completo: null, teste: true } }),
  ];
  for (const value of malformed) {
    assert.equal(parseBillingStatus(value), null, JSON.stringify(value));
  }
});

test("parseBillingStatus: link de checkout só entra se for https (hostil → resposta rejeitada)", () => {
  const hostile = [
    "http://pay.test/x",
    "javascript:alert(1)",
    "data:text/html,oi",
    "ftp://pay.test/x",
    "",
    "pay.test/x",
    "https://",
    "not a url",
  ];
  for (const link of hostile) {
    const value = withPatch({ checkout: { essencial: link, completo: null, teste: null } });
    assert.equal(parseBillingStatus(value), null, link);
  }
});

test("parseBillingStatus: teste hostil rejeita a resposta inteira, como os outros planos", () => {
  const hostile = ["http://pay.test/teste", "javascript:alert(1)", "data:text/html,oi", "", "not a url"];
  for (const link of hostile) {
    const value = withPatch({ checkout: { essencial: null, completo: null, teste: link } });
    assert.equal(parseBillingStatus(value), null, link);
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

test("showSubscriptionEntry: oculta só com enforced=false e os três checkouts nulos", () => {
  const status = (
    enforced: boolean,
    essencial: string | null,
    completo: string | null,
    teste: string | null = null,
  ): BillingStatus => ({
    enforced,
    plan: null,
    late: false,
    checkout: { essencial, completo, teste },
  });
  const link = "https://pay.test/x";
  assert.equal(showSubscriptionEntry(status(false, null, null)), false);
  assert.equal(showSubscriptionEntry(status(false, link, null)), true);
  assert.equal(showSubscriptionEntry(status(false, null, link)), true);
  assert.equal(showSubscriptionEntry(status(false, null, null, link)), true);
  assert.equal(showSubscriptionEntry(status(true, null, null)), true);
  assert.equal(showSubscriptionEntry(null), false);
});
