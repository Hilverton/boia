import assert from "node:assert/strict";
import test from "node:test";

import type Stripe from "stripe";

import {
  BillingConflictError,
  BillingGrantError,
  processStripeEvent,
  reduceSubscription,
  type BillingStore,
  type RecordEventInput,
  type ReduceContext,
  type SubscriptionRow,
  type SubscriptionWrite,
} from "./apply.ts";
import type { SubscriptionAction } from "./events.ts";
import type { BillingStripe, SubscriptionSnapshot } from "./subscription.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOW = new Date("2026-06-01T12:00:00.000Z");
const PLAN_IDS = { essencial: "price_essencial", completo: "price_completo" };
const USER = "11111111-1111-4111-8111-111111111111";
const OTHER_USER = "22222222-2222-4222-8222-222222222222";
const PERIOD_END_SECONDS = Date.parse("2026-07-01T00:00:00.000Z") / 1000;
const ENDED_SECONDS = Date.parse("2026-05-20T00:00:00.000Z") / 1000;
const PERIOD_END_ISO = "2026-07-01T00:00:00.000Z";
const CTX: ReduceContext = { now: NOW, planIds: PLAN_IDS, linkUserId: null };
const SYNC: SubscriptionAction = { type: "sync" };

function snap(overrides: Partial<SubscriptionSnapshot> = {}): SubscriptionSnapshot {
  return {
    id: "sub_1",
    customerId: "cus_1",
    status: "active",
    priceId: "price_essencial",
    currentPeriodStart: null,
    currentPeriodEnd: PERIOD_END_SECONDS,
    endedAt: null,
    latestInvoiceId: "in_1",
    latestInvoicePaid: true,
    metadataUserId: USER,
    ...overrides,
  };
}

function row(overrides: Partial<SubscriptionRow> = {}): SubscriptionRow {
  return {
    subscription_key: "sub_1",
    order_id: "in_1",
    email: null,
    user_id: USER,
    customer_id: "cus_1",
    plan: "essencial",
    status: "active",
    access_until: "2026-06-15T00:00:00.000Z",
    revoked_order_ids: [],
    updated_at: "2026-05-01T00:00:00.000Z",
    ...overrides,
  };
}

/** Evento como o SDK entrega (só os campos que o billing lê). */
function event(id: string, type: string, object: unknown): Stripe.Event {
  return { id, object: "event", type, data: { object } } as unknown as Stripe.Event;
}

function invoiceOf(id: string, subscriptionId: string | null) {
  return {
    id,
    parent: subscriptionId
      ? { type: "subscription_details", subscription_details: { subscription: subscriptionId } }
      : null,
  };
}

// ---------------------------------------------------------------------------
// reduceSubscription (função pura)
// ---------------------------------------------------------------------------

test("mapeia active: plano pelo price id, fim do período do item, cliente, fatura e vínculo", () => {
  const next = reduceSubscription(null, snap(), SYNC, { ...CTX, linkUserId: USER });
  assert.deepEqual(next, {
    subscription_key: "sub_1",
    order_id: "in_1",
    email: null,
    user_id: USER,
    customer_id: "cus_1",
    plan: "essencial",
    status: "active",
    access_until: PERIOD_END_ISO,
    revoked_order_ids: [],
  });
});

test("mapeia trialing como active", () => {
  const next = reduceSubscription(null, snap({ status: "trialing" }), SYNC, CTX);
  assert.equal(next?.status, "active");
  assert.equal(next?.access_until, PERIOD_END_ISO);
});

test("active com o price do completo grava o plano completo", () => {
  const next = reduceSubscription(null, snap({ priceId: "price_completo" }), SYNC, CTX);
  assert.equal(next?.plan, "completo");
});

test("past_due e paused viram late sem estender access_until nem trocar o plano", () => {
  for (const status of ["past_due", "paused"]) {
    const next = reduceSubscription(
      row({ access_until: "2026-06-15T00:00:00.000Z", plan: "essencial" }),
      snap({ status, priceId: "price_completo" }),
      SYNC,
      CTX,
    );
    assert.equal(next?.status, "late", status);
    assert.equal(next?.access_until, "2026-06-15T00:00:00.000Z", status);
    assert.equal(next?.plan, "essencial", status);
  }
});

test("late em linha nova não concede acesso: access_until fica null", () => {
  const next = reduceSubscription(null, snap({ status: "past_due" }), SYNC, CTX);
  assert.equal(next?.status, "late");
  assert.equal(next?.access_until, null);
  assert.equal(next?.plan, "essencial");
});

test("unpaid vira late com access_until = agora", () => {
  const next = reduceSubscription(row(), snap({ status: "unpaid" }), SYNC, CTX);
  assert.equal(next?.status, "late");
  assert.equal(next?.access_until, NOW.toISOString());
});

test("canceled vira canceled com access_until = ended_at e mantém o plano", () => {
  const next = reduceSubscription(
    row({ plan: "completo" }),
    snap({ status: "canceled", endedAt: ENDED_SECONDS, priceId: "price_essencial" }),
    SYNC,
    CTX,
  );
  assert.equal(next?.status, "canceled");
  assert.equal(next?.access_until, new Date(ENDED_SECONDS * 1000).toISOString());
  assert.equal(next?.plan, "completo");
});

test("incomplete e incomplete_expired não escrevem nada", () => {
  for (const status of ["incomplete", "incomplete_expired"]) {
    assert.equal(reduceSubscription(null, snap({ status }), SYNC, CTX), null, status);
    assert.equal(reduceSubscription(row(), snap({ status }), SYNC, CTX), null, status);
  }
});

test("status desconhecido não escreve nada", () => {
  assert.equal(reduceSubscription(null, snap({ status: "novo_status" }), SYNC, CTX), null);
});

test("active com price id desconhecido lança e não concede acesso", () => {
  for (const priceId of ["price_outro", null]) {
    assert.throws(
      () => reduceSubscription(null, snap({ priceId }), SYNC, CTX),
      (error: unknown) => error instanceof BillingGrantError && error.reason === "unknown_price",
    );
  }
});

test("active sem fim de período lança: nada é concedido sem data", () => {
  assert.throws(
    () => reduceSubscription(null, snap({ currentPeriodEnd: null }), SYNC, CTX),
    (error: unknown) => error instanceof BillingGrantError && error.reason === "no_access_date",
  );
});

test("price id desconhecido em late ou canceled não lança: o plano só é preenchido se faltava", () => {
  const late = reduceSubscription(null, snap({ status: "past_due", priceId: "price_outro" }), SYNC, CTX);
  assert.equal(late?.plan, null);
  const canceled = reduceSubscription(row({ plan: null }), snap({ status: "canceled", priceId: "price_outro", endedAt: ENDED_SECONDS }), SYNC, CTX);
  assert.equal(canceled?.plan, null);
});

test("vínculo de usuário: preenche linha sem user_id e nunca troca um vínculo existente", () => {
  const fresh = reduceSubscription(row({ user_id: null }), snap(), SYNC, { ...CTX, linkUserId: USER });
  assert.equal(fresh?.user_id, USER);

  const kept = reduceSubscription(row({ user_id: OTHER_USER }), snap(), SYNC, { ...CTX, linkUserId: USER });
  assert.equal(kept?.user_id, OTHER_USER);
});

test("sem linkUserId (metadata inválido ou usuário inexistente), a linha nova fica sem user_id", () => {
  const next = reduceSubscription(null, snap({ metadataUserId: "nao-e-uuid" }), SYNC, { ...CTX, linkUserId: null });
  assert.equal(next?.user_id, null);
});

test("estorno total: refunded, acesso até agora, fatura na lista e order_id na fatura", () => {
  const next = reduceSubscription(row(), snap(), { type: "revoke", status: "refunded", invoiceId: "in_1" }, CTX);
  assert.equal(next?.status, "refunded");
  assert.equal(next?.access_until, NOW.toISOString());
  assert.deepEqual(next?.revoked_order_ids, ["in_1"]);
  assert.equal(next?.order_id, "in_1");
});

test("chargeback: status chargeback, mesma regra de revogação", () => {
  const next = reduceSubscription(row(), snap(), { type: "revoke", status: "chargeback", invoiceId: "in_1" }, CTX);
  assert.equal(next?.status, "chargeback");
  assert.equal(next?.access_until, NOW.toISOString());
  assert.deepEqual(next?.revoked_order_ids, ["in_1"]);
});

test("revogar a mesma fatura de novo não repete o id na lista", () => {
  const once = reduceSubscription(row(), snap(), { type: "revoke", status: "refunded", invoiceId: "in_1" }, CTX);
  const twice = reduceSubscription(
    row({ status: "refunded", revoked_order_ids: once?.revoked_order_ids ?? [] }),
    snap(),
    { type: "revoke", status: "refunded", invoiceId: "in_1" },
    CTX,
  );
  assert.deepEqual(twice?.revoked_order_ids, ["in_1"]);
});

test("estorno ou chargeback: eventos de sincronização não reativam (fatura mais recente revogada)", () => {
  const revoked = row({ status: "refunded", revoked_order_ids: ["in_1"], access_until: NOW.toISOString() });
  for (const status of ["active", "past_due", "canceled", "trialing"]) {
    assert.equal(reduceSubscription(revoked, snap({ status, latestInvoiceId: "in_1" }), SYNC, CTX), null, status);
  }
  const charged = row({ status: "chargeback", revoked_order_ids: ["in_1"] });
  assert.equal(reduceSubscription(charged, snap({ latestInvoiceId: "in_1" }), SYNC, CTX), null);
});

test("estorno: fatura antiga paga de novo (replay) não reativa a fatura revogada", () => {
  const revoked = row({ status: "refunded", revoked_order_ids: ["in_1"] });
  const replay = { type: "paid", invoiceId: "in_1" } as const;
  assert.equal(reduceSubscription(revoked, snap({ latestInvoiceId: "in_1" }), replay, CTX), null);
});

test("estorno: fatura nova paga e mais recente reativa, com o novo access_until e a fatura nova", () => {
  const revoked = row({ status: "refunded", revoked_order_ids: ["in_1"], access_until: NOW.toISOString() });
  const next = reduceSubscription(
    revoked,
    snap({ latestInvoiceId: "in_2", priceId: "price_completo" }),
    { type: "paid", invoiceId: "in_2" },
    CTX,
  );
  assert.equal(next?.status, "active");
  assert.equal(next?.plan, "completo");
  assert.equal(next?.access_until, PERIOD_END_ISO);
  assert.equal(next?.order_id, "in_2");
  assert.deepEqual(next?.revoked_order_ids, ["in_1"]);
});

test("estorno: fatura nova ainda não paga (sync, ou paid de outra fatura) não reativa", () => {
  const revoked = row({ status: "refunded", revoked_order_ids: ["in_1"] });
  assert.equal(reduceSubscription(revoked, snap({ latestInvoiceId: "in_2" }), SYNC, CTX), null);
  assert.equal(
    reduceSubscription(revoked, snap({ latestInvoiceId: "in_2" }), { type: "paid", invoiceId: "in_3" }, CTX),
    null,
  );
});

test("estorno: fatura nova paga mas assinatura atrasada não reativa", () => {
  const revoked = row({ status: "refunded", revoked_order_ids: ["in_1"] });
  assert.equal(
    reduceSubscription(revoked, snap({ status: "past_due", latestInvoiceId: "in_2" }), { type: "paid", invoiceId: "in_2" }, CTX),
    null,
  );
});

test("estorno: um novo estorno de outra fatura entra na lista e continua revogado", () => {
  const revoked = row({ status: "refunded", revoked_order_ids: ["in_1"] });
  const next = reduceSubscription(
    revoked,
    snap({ latestInvoiceId: "in_2" }),
    { type: "revoke", status: "chargeback", invoiceId: "in_2" },
    CTX,
  );
  assert.equal(next?.status, "chargeback");
  assert.deepEqual(next?.revoked_order_ids, ["in_1", "in_2"]);
});

// ---------------------------------------------------------------------------
// processStripeEvent (com store e porta Stripe falsas)
// ---------------------------------------------------------------------------

function fakeStore(initial: SubscriptionRow[] = [], users: string[] = [USER]) {
  const subs = new Map<string, SubscriptionRow>(
    initial.map((r): [string, SubscriptionRow] => [r.subscription_key, { ...r }]),
  );
  const events = new Map<string, RecordEventInput>();
  const writes: string[] = [];
  let stamp = 0;
  const nextStamp = () => {
    stamp += 1;
    return `2026-06-01T00:00:00.${String(stamp).padStart(6, "0")}+00:00`;
  };
  const store: BillingStore & { conflictsLeft: number } = {
    conflictsLeft: 0,
    async hasEvent(key) {
      return events.has(key);
    },
    async findSubscription(key) {
      const found = subs.get(key);
      return found ? { ...found } : null;
    },
    async insertSubscription(write: SubscriptionWrite) {
      if (subs.has(write.subscription_key)) return "conflict";
      subs.set(write.subscription_key, { ...write, updated_at: nextStamp() });
      writes.push("insert");
      return "inserted";
    },
    async updateSubscription(key, expectedUpdatedAt, write: SubscriptionWrite) {
      if (this.conflictsLeft > 0) {
        this.conflictsLeft -= 1;
        return "conflict";
      }
      const current = subs.get(key);
      if (!current || current.updated_at !== expectedUpdatedAt) return "conflict";
      subs.set(key, { ...write, updated_at: nextStamp() });
      writes.push("update");
      return "updated";
    },
    async recordEvent(input) {
      if (events.has(input.eventKey)) return "duplicate";
      events.set(input.eventKey, input);
      writes.push("record");
      return "inserted";
    },
    async userExists(id) {
      // Como o Postgres: a coluna users.id é uuid, e um texto que não é uuid estoura o erro.
      if (!UUID.test(id)) throw new Error("invalid input syntax for type uuid");
      return users.includes(id);
    },
  };
  return { store, subs, events, writes };
}

function fakeStripe(subscriptions: Record<string, SubscriptionSnapshot>, charges: Record<string, { invoiceId: string; subscriptionId: string } | null> = {}) {
  const calls: string[] = [];
  const port: BillingStripe = {
    async retrieveSubscription(id) {
      calls.push(`subscription:${id}`);
      const found = subscriptions[id];
      if (!found) throw new Error(`no subscription ${id}`);
      return found;
    },
    async chargeSubscription(id) {
      calls.push(`charge:${id}`);
      return charges[id] ?? null;
    },
  };
  return { port, calls };
}

function deps(store: BillingStore, stripe: BillingStripe) {
  return { store, stripe, planIds: PLAN_IDS, now: () => NOW };
}

test("processa evento de assinatura: cria a linha e registra o evento depois da escrita", async () => {
  const { store, subs, events, writes } = fakeStore();
  const { port, calls } = fakeStripe({ sub_1: snap({ metadataUserId: USER }) });

  const outcome = await processStripeEvent(
    deps(store, port),
    event("evt_1", "customer.subscription.created", { id: "sub_1" }),
  );

  assert.equal(outcome, "processed");
  assert.deepEqual(calls, ["subscription:sub_1"]);
  assert.equal(subs.get("sub_1")?.status, "active");
  assert.equal(subs.get("sub_1")?.user_id, USER);
  assert.deepEqual(writes, ["insert", "record"]);
  assert.equal(events.get("evt_1")?.subscriptionKey, "sub_1");
  assert.equal(events.get("evt_1")?.orderId, null);
});

test("evento repetido: responde duplicate sem chamar a API nem gravar de novo", async () => {
  const { store, events, writes } = fakeStore();
  events.set("evt_1", { eventKey: "evt_1", eventType: "x", orderId: null, subscriptionKey: null });
  const { port, calls } = fakeStripe({ sub_1: snap() });

  const outcome = await processStripeEvent(deps(store, port), event("evt_1", "customer.subscription.updated", { id: "sub_1" }));

  assert.equal(outcome, "duplicate");
  assert.deepEqual(calls, []);
  assert.deepEqual(writes, []);
});

test("tipo não tratado: unhandled, sem ler nem gravar nada", async () => {
  const { store, writes } = fakeStore();
  const { port, calls } = fakeStripe({});

  const outcome = await processStripeEvent(deps(store, port), event("evt_9", "payment_intent.created", {}));

  assert.equal(outcome, "unhandled");
  assert.deepEqual(calls, []);
  assert.deepEqual(writes, []);
});

test("price id desconhecido: lança, não concede e não registra o evento", async () => {
  const { store, subs, events } = fakeStore();
  const { port } = fakeStripe({ sub_1: snap({ priceId: "price_outro" }) });

  await assert.rejects(
    processStripeEvent(deps(store, port), event("evt_1", "customer.subscription.created", { id: "sub_1" })),
    (error: unknown) => error instanceof BillingGrantError && error.reason === "unknown_price",
  );
  assert.equal(subs.size, 0);
  assert.equal(events.size, 0);
});

test("o payload não manda: vale o estado que a API devolve, mesmo que o evento diga outra coisa", async () => {
  const { store, subs } = fakeStore([row()]);
  const { port } = fakeStripe({ sub_1: snap({ status: "canceled", endedAt: ENDED_SECONDS }) });

  await processStripeEvent(
    deps(store, port),
    event("evt_old", "customer.subscription.updated", { id: "sub_1", status: "active" }),
  );

  assert.equal(subs.get("sub_1")?.status, "canceled");
});

test("conflito de concorrência: relê a linha e a API e grava de novo", async () => {
  const { store, subs, writes } = fakeStore([row()]);
  store.conflictsLeft = 1;
  const { port, calls } = fakeStripe({ sub_1: snap({ status: "past_due" }) });

  const outcome = await processStripeEvent(deps(store, port), event("evt_1", "invoice.payment_failed", invoiceOf("in_1", "sub_1")));

  assert.equal(outcome, "processed");
  assert.deepEqual(calls, ["subscription:sub_1", "subscription:sub_1"]);
  assert.equal(subs.get("sub_1")?.status, "late");
  assert.deepEqual(writes, ["update", "record"]);
});

test("conflito persistente: três tentativas, erro, e o evento não fica registrado", async () => {
  const { store, events } = fakeStore([row()]);
  store.conflictsLeft = 10;
  const { port, calls } = fakeStripe({ sub_1: snap({ status: "past_due" }) });

  await assert.rejects(
    processStripeEvent(deps(store, port), event("evt_1", "invoice.payment_failed", invoiceOf("in_1", "sub_1"))),
    BillingConflictError,
  );
  assert.equal(calls.length, 3);
  assert.equal(events.size, 0);
});

test("a linha muda entre a leitura da linha e a da API: a foto antiga da API não grava por cima", async () => {
  const { store, subs, writes } = fakeStore([row()]);
  const calls: string[] = [];
  const ENDED_ISO = new Date(ENDED_SECONDS * 1000).toISOString();
  const stripe: BillingStripe = {
    async retrieveSubscription(id) {
      calls.push(`subscription:${id}`);
      if (calls.length === 1) {
        // Outra requisição (o cancelamento) grava exatamente entre as duas leituras.
        const current = await store.findSubscription(id);
        assert.ok(current);
        await store.updateSubscription(id, current.updated_at, row({ status: "canceled", access_until: ENDED_ISO }));
        return snap({ status: "active" }); // foto antiga, de antes do cancelamento
      }
      return snap({ status: "canceled", endedAt: ENDED_SECONDS });
    },
    async chargeSubscription() {
      return null;
    },
  };

  const outcome = await processStripeEvent(
    deps(store, stripe),
    event("evt_1", "customer.subscription.updated", { id: "sub_1" }),
  );

  assert.equal(outcome, "processed");
  // A primeira tentativa perde o CAS (updated_at mudou); a segunda relê a linha e a API.
  assert.deepEqual(calls, ["subscription:sub_1", "subscription:sub_1"]);
  assert.equal(subs.get("sub_1")?.status, "canceled");
  assert.equal(subs.get("sub_1")?.access_until, ENDED_ISO);
  assert.deepEqual(writes, ["update", "update", "record"]);
});

test("estorno total pela cobrança: resolve cobrança -> fatura -> assinatura e revoga", async () => {
  const { store, subs, events } = fakeStore([row()]);
  const { port, calls } = fakeStripe(
    { sub_1: snap() },
    { ch_1: { invoiceId: "in_1", subscriptionId: "sub_1" } },
  );

  const outcome = await processStripeEvent(deps(store, port), event("evt_r", "charge.refunded", { id: "ch_1", refunded: true }));

  assert.equal(outcome, "processed");
  assert.deepEqual(calls, ["charge:ch_1", "subscription:sub_1"]);
  assert.equal(subs.get("sub_1")?.status, "refunded");
  assert.deepEqual(subs.get("sub_1")?.revoked_order_ids, ["in_1"]);
  assert.equal(events.get("evt_r")?.orderId, "in_1");
  assert.equal(events.get("evt_r")?.subscriptionKey, "sub_1");
});

test("estorno parcial: nada é lido nem gravado na assinatura; o evento fica registrado como ignorado", async () => {
  const { store, subs, events, writes } = fakeStore([row()]);
  const { port, calls } = fakeStripe({ sub_1: snap() }, { ch_1: { invoiceId: "in_1", subscriptionId: "sub_1" } });

  const outcome = await processStripeEvent(deps(store, port), event("evt_p", "charge.refunded", { id: "ch_1", refunded: false }));

  assert.equal(outcome, "ignored");
  assert.deepEqual(calls, []);
  assert.equal(subs.get("sub_1")?.status, "active");
  assert.deepEqual(writes, ["record"]);
  assert.equal(events.has("evt_p"), true);
});

test("chargeback pela disputa: resolve a cobrança e marca chargeback, e a revogação é pegajosa", async () => {
  const { store, subs } = fakeStore([row()]);
  const { port } = fakeStripe({ sub_1: snap() }, { ch_1: { invoiceId: "in_1", subscriptionId: "sub_1" } });

  const outcome = await processStripeEvent(
    deps(store, port),
    event("evt_d", "charge.dispute.created", { id: "dp_1", charge: "ch_1" }),
  );
  assert.equal(outcome, "processed");
  assert.equal(subs.get("sub_1")?.status, "chargeback");

  // Um sync depois da disputa, com a API ainda mostrando a fatura revogada, não reativa.
  await processStripeEvent(deps(store, port), event("evt_u", "customer.subscription.updated", { id: "sub_1" }));
  assert.equal(subs.get("sub_1")?.status, "chargeback");
});

test("cobrança que não pertence a uma assinatura: ignorada, sem gravar", async () => {
  const { store, subs, events } = fakeStore([row()]);
  const { port } = fakeStripe({ sub_1: snap() }, { ch_9: null });

  const outcome = await processStripeEvent(deps(store, port), event("evt_9", "charge.refunded", { id: "ch_9", refunded: true }));

  assert.equal(outcome, "ignored");
  assert.equal(subs.get("sub_1")?.status, "active");
  assert.equal(events.has("evt_9"), true);
});

test("fatura paga reativa a linha revogada quando é a mais recente", async () => {
  const { store, subs } = fakeStore([row({ status: "refunded", revoked_order_ids: ["in_1"] })]);
  const { port } = fakeStripe({ sub_1: snap({ latestInvoiceId: "in_2" }) });

  await processStripeEvent(deps(store, port), event("evt_paid", "invoice.paid", invoiceOf("in_2", "sub_1")));

  assert.equal(subs.get("sub_1")?.status, "active");
  assert.equal(subs.get("sub_1")?.order_id, "in_2");
});

test("sincronização de assinatura antes da fatura paga não reativa; a fatura paga reativa depois", async () => {
  const { store, subs } = fakeStore([row({ status: "refunded", revoked_order_ids: ["in_1"] })]);
  const { port } = fakeStripe({ sub_1: snap({ latestInvoiceId: "in_2" }) });

  await processStripeEvent(deps(store, port), event("evt_u", "customer.subscription.updated", { id: "sub_1" }));
  assert.equal(subs.get("sub_1")?.status, "refunded");

  await processStripeEvent(deps(store, port), event("evt_paid", "invoice.paid", invoiceOf("in_2", "sub_1")));
  assert.equal(subs.get("sub_1")?.status, "active");
});

test("falha de pagamento: late sem estender o acesso", async () => {
  const { store, subs } = fakeStore([row({ access_until: "2026-06-15T00:00:00.000Z" })]);
  const { port } = fakeStripe({ sub_1: snap({ status: "past_due" }) });

  await processStripeEvent(deps(store, port), event("evt_f", "invoice.payment_failed", invoiceOf("in_1", "sub_1")));

  assert.equal(subs.get("sub_1")?.status, "late");
  assert.equal(subs.get("sub_1")?.access_until, "2026-06-15T00:00:00.000Z");
});

test("user_id do metadata: formato inválido e usuário inexistente não vinculam", async () => {
  for (const metadataUserId of ["nao-e-uuid", "33333333-3333-4333-8333-333333333333"]) {
    const { store, subs } = fakeStore([], [USER]);
    const { port } = fakeStripe({ sub_1: snap({ metadataUserId }) });
    await processStripeEvent(deps(store, port), event("evt_1", "customer.subscription.created", { id: "sub_1" }));
    assert.equal(subs.get("sub_1")?.user_id, null, metadataUserId);
    assert.equal(subs.get("sub_1")?.status, "active", metadataUserId);
  }
});

test("user_id já vinculado não é trocado pelo metadata", async () => {
  const { store, subs } = fakeStore([row({ user_id: OTHER_USER })], [USER, OTHER_USER]);
  const { port } = fakeStripe({ sub_1: snap({ metadataUserId: USER }) });

  await processStripeEvent(deps(store, port), event("evt_1", "customer.subscription.updated", { id: "sub_1" }));

  assert.equal(subs.get("sub_1")?.user_id, OTHER_USER);
});

test("linhas manuais (manual:) não são tocadas pelo webhook", async () => {
  const manual = row({ subscription_key: "manual:compra-1", user_id: OTHER_USER, status: "active" });
  const { store, subs } = fakeStore([manual]);
  const { port } = fakeStripe({ sub_1: snap({ status: "canceled", endedAt: ENDED_SECONDS }) });

  await processStripeEvent(deps(store, port), event("evt_1", "customer.subscription.deleted", { id: "sub_1" }));

  assert.deepEqual(subs.get("manual:compra-1"), manual);
});

// ---------------------------------------------------------------------------
// Renovação: access_until só avança com fatura paga
// ---------------------------------------------------------------------------

const PAID_UNTIL = "2026-06-01T00:00:00.000Z";
const unpaidRenewal = (overrides: Partial<SubscriptionSnapshot> = {}) =>
  snap({ latestInvoiceId: "in_2", latestInvoicePaid: false, ...overrides });

test("renovação sem fatura paga mantém a data anterior, também com trialing e no formato do Postgres", () => {
  for (const status of ["active", "trialing"]) {
    for (const previous of [PAID_UNTIL, "2026-06-01T00:00:00+00:00"]) {
      const next = reduceSubscription(row({ access_until: previous }), unpaidRenewal({ status }), SYNC, CTX);
      assert.equal(next?.access_until, previous, `${status} ${previous}`);
      assert.equal(next?.status, "active");
    }
  }
});

test("renovação aberta ganha carência de 24 h a partir do início do período, sem acumular", () => {
  const start = Date.parse(PAID_UNTIL) / 1000;
  const grace = "2026-06-02T00:00:00.000Z";
  const open = unpaidRenewal({ currentPeriodStart: start });
  const first = reduceSubscription(row({ access_until: PAID_UNTIL }), open, SYNC, CTX);
  assert.equal(first?.access_until, grace);
  const again = reduceSubscription(row({ access_until: grace }), open, SYNC, CTX);
  assert.equal(again?.access_until, grace);
  assert.equal(reduceSubscription(null, open, SYNC, CTX)?.access_until, null);
});

test("renovação com a fatura mais recente paga avança: pelo status na API ou pelo invoice.paid dela", () => {
  const current = row({ access_until: PAID_UNTIL });
  const fromApi = reduceSubscription(current, snap({ latestInvoiceId: "in_2" }), SYNC, CTX);
  assert.equal(fromApi?.access_until, PERIOD_END_ISO);

  const fromEvent = reduceSubscription(current, unpaidRenewal(), { type: "paid", invoiceId: "in_2" }, CTX);
  assert.equal(fromEvent?.access_until, PERIOD_END_ISO);
});

test("invoice.paid de uma fatura anterior não prova o pagamento do período novo", () => {
  const next = reduceSubscription(
    row({ access_until: PAID_UNTIL }),
    unpaidRenewal(),
    { type: "paid", invoiceId: "in_1" },
    CTX,
  );
  assert.equal(next?.access_until, PAID_UNTIL);
});

test("primeira assinatura sem fatura paga não recebe data; com a fatura paga recebe", () => {
  assert.equal(reduceSubscription(null, unpaidRenewal(), SYNC, CTX)?.access_until, null);
  assert.equal(reduceSubscription(null, snap(), SYNC, CTX)?.access_until, PERIOD_END_ISO);
});

test("sem fatura paga a data pode recuar: o fim do período menor que o anterior é aplicado", () => {
  const next = reduceSubscription(row({ access_until: "2027-06-01T00:00:00.000Z" }), unpaidRenewal(), SYNC, CTX);
  assert.equal(next?.access_until, PERIOD_END_ISO);
});

test("renovação que falha: a data não anda; o invoice.paid posterior avança; eventos fora de ordem não desfazem", async () => {
  const { store, subs } = fakeStore([row({ access_until: PAID_UNTIL })]);
  const state = { sub_1: unpaidRenewal() };
  const { port } = fakeStripe(state);
  const apply = (id: string, type: string, object: unknown) =>
    processStripeEvent(deps(store, port), event(id, type, object));

  await apply("evt_1", "customer.subscription.updated", { id: "sub_1" });
  assert.equal(subs.get("sub_1")?.access_until, PAID_UNTIL);

  state.sub_1 = unpaidRenewal({ status: "past_due" });
  await apply("evt_2", "invoice.payment_failed", invoiceOf("in_2", "sub_1"));
  assert.equal(subs.get("sub_1")?.status, "late");
  assert.equal(subs.get("sub_1")?.access_until, PAID_UNTIL);

  state.sub_1 = snap({ latestInvoiceId: "in_2" });
  await apply("evt_3", "invoice.paid", invoiceOf("in_2", "sub_1"));
  assert.equal(subs.get("sub_1")?.status, "active");
  assert.equal(subs.get("sub_1")?.access_until, PERIOD_END_ISO);

  // Entregas atrasadas: a API já mostra a fatura paga, então nada recua.
  await apply("evt_4", "customer.subscription.updated", { id: "sub_1" });
  await apply("evt_5", "invoice.paid", invoiceOf("in_1", "sub_1"));
  assert.equal(subs.get("sub_1")?.access_until, PERIOD_END_ISO);
});
