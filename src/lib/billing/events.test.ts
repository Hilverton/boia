import assert from "node:assert/strict";
import test from "node:test";

import type Stripe from "stripe";

import { toBillingTask } from "./events.ts";

/** Evento como o SDK entrega (só os campos que o billing lê). */
function event(type: string, object: unknown): Stripe.Event {
  return { id: "evt_1", object: "event", type, data: { object } } as unknown as Stripe.Event;
}

test("checkout.session.completed: assinatura por id ou objeto expandido; sem assinatura não faz nada", () => {
  assert.deepEqual(
    toBillingTask(event("checkout.session.completed", { subscription: "sub_1" })),
    { kind: "subscription", subscriptionId: "sub_1", action: { type: "sync" }, invoiceId: null },
  );
  assert.deepEqual(
    toBillingTask(event("checkout.session.completed", { subscription: { id: "sub_2" } })),
    { kind: "subscription", subscriptionId: "sub_2", action: { type: "sync" }, invoiceId: null },
  );
  assert.deepEqual(toBillingTask(event("checkout.session.completed", { subscription: null })), { kind: "none" });
});

test("customer.subscription.created|updated|deleted: sincroniza a assinatura do próprio objeto", () => {
  for (const type of ["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"]) {
    assert.deepEqual(
      toBillingTask(event(type, { id: "sub_1", status: "active" })),
      { kind: "subscription", subscriptionId: "sub_1", action: { type: "sync" }, invoiceId: null },
      type,
    );
  }
});

test("invoice.paid: usa a fatura paga e a assinatura de invoice.parent", () => {
  const invoice = { id: "in_2", parent: { type: "subscription_details", subscription_details: { subscription: "sub_1" } } };
  assert.deepEqual(toBillingTask(event("invoice.paid", invoice)), {
    kind: "subscription",
    subscriptionId: "sub_1",
    action: { type: "paid", invoiceId: "in_2" },
    invoiceId: "in_2",
  });
});

test("invoice.paid sem assinatura (fatura avulsa) não faz nada", () => {
  assert.deepEqual(toBillingTask(event("invoice.paid", { id: "in_3", parent: null })), { kind: "none" });
});

test("invoice.payment_failed: sincroniza a assinatura com a fatura da falha", () => {
  const invoice = { id: "in_4", parent: { type: "subscription_details", subscription_details: { subscription: "sub_1" } } };
  assert.deepEqual(toBillingTask(event("invoice.payment_failed", invoice)), {
    kind: "subscription",
    subscriptionId: "sub_1",
    action: { type: "sync" },
    invoiceId: "in_4",
  });
});

test("charge.refunded: só estorno total (refunded === true) vira tarefa; parcial é ignorado", () => {
  assert.deepEqual(toBillingTask(event("charge.refunded", { id: "ch_1", refunded: true })), {
    kind: "charge",
    chargeId: "ch_1",
    status: "refunded",
  });
  assert.deepEqual(toBillingTask(event("charge.refunded", { id: "ch_1", refunded: false })), { kind: "none" });
});

test("charge.dispute.created: a cobrança da disputa, por id ou objeto expandido, vira chargeback", () => {
  assert.deepEqual(toBillingTask(event("charge.dispute.created", { id: "dp_1", charge: "ch_1" })), {
    kind: "charge",
    chargeId: "ch_1",
    status: "chargeback",
  });
  assert.deepEqual(toBillingTask(event("charge.dispute.created", { id: "dp_1", charge: { id: "ch_2" } })), {
    kind: "charge",
    chargeId: "ch_2",
    status: "chargeback",
  });
});

test("tipos não tratados devolvem null, inclusive os que o Stripe envia e o billing ignora", () => {
  for (const type of ["payment_intent.succeeded", "invoice.created", "charge.succeeded", "customer.updated"]) {
    assert.equal(toBillingTask(event(type, {})), null, type);
  }
});
