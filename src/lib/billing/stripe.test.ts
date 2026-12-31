import assert from "node:assert/strict";
import test from "node:test";

import Stripe from "stripe";

import {
  createStripeBillingPort,
  hasLiveSubscription,
  stripeConfigFromEnv,
  verifyStripeEvent,
} from "./stripe.ts";
import type { SubscriptionLike } from "./subscription.ts";
import { idOf, isEnded, isLive, snapshotOf } from "./subscription.ts";

const SECRET = "whsec_teste_nao_real";
const client = new Stripe("sk_test_nao_real");

// ---------------------------------------------------------------------------
// Configuração do ambiente
// ---------------------------------------------------------------------------

test("config: chaves aparadas, vazias contam como ausentes, price ids dos planos", () => {
  const config = stripeConfigFromEnv({
    STRIPE_SECRET_KEY: " sk_x ",
    STRIPE_WEBHOOK_SECRET: "  ",
    STRIPE_PRICE_ESSENCIAL: "price_e",
    STRIPE_PRICE_COMPLETO: "",
  });
  assert.deepEqual(config, { secretKey: "sk_x", webhookSecret: null, prices: { essencial: "price_e" } });
});

test("config: só os nomes STRIPE_PRICE_* definem o preço de um plano", () => {
  const config = stripeConfigFromEnv({ STRIPE_PLAN_ESSENCIAL: "x", PRICE_ESSENCIAL: "y" });
  assert.deepEqual(config, { secretKey: null, webhookSecret: null, prices: {} });
});

// ---------------------------------------------------------------------------
// Assinatura do webhook (SDK real, sem rede)
// ---------------------------------------------------------------------------

const PAYLOAD = JSON.stringify({
  id: "evt_1",
  object: "event",
  type: "invoice.paid",
  data: { object: { id: "in_1" } },
});
const bytes = (text: string) => new TextEncoder().encode(text);

test("webhook: assinatura válida sobre o corpo cru devolve o evento", () => {
  const header = client.webhooks.generateTestHeaderString({ payload: PAYLOAD, secret: SECRET });
  const event = verifyStripeEvent(client, bytes(PAYLOAD), header, SECRET);
  assert.equal(event?.id, "evt_1");
  assert.equal(event?.type, "invoice.paid");
});

test("webhook: assinatura inválida (segredo errado, corpo alterado, cabeçalho ausente) devolve null", () => {
  const header = client.webhooks.generateTestHeaderString({ payload: PAYLOAD, secret: SECRET });
  assert.equal(verifyStripeEvent(client, bytes(PAYLOAD), header, "whsec_outro"), null);
  assert.equal(verifyStripeEvent(client, bytes(PAYLOAD.replace("in_1", "in_2")), header, SECRET), null);
  assert.equal(verifyStripeEvent(client, bytes(PAYLOAD), "", SECRET), null);
  assert.equal(verifyStripeEvent(client, bytes(PAYLOAD), "t=1,v1=00", SECRET), null);
});

// ---------------------------------------------------------------------------
// Assinatura como o billing lê
// ---------------------------------------------------------------------------

function sample(overrides: Partial<SubscriptionLike> = {}): SubscriptionLike {
  return {
    id: "sub_1",
    status: "active",
    customer: { id: "cus_1" },
    ended_at: null,
    latest_invoice: { id: "in_7" },
    metadata: { user_id: "11111111-1111-4111-8111-111111111111" },
    items: { data: [{ current_period_end: 1_780_000_000, price: { id: "price_completo" } }] },
    ...overrides,
  };
}

test("snapshot: cliente, fatura e price vêm de objetos expandidos; fim do período vem do item", () => {
  assert.deepEqual(snapshotOf(sample()), {
    id: "sub_1",
    customerId: "cus_1",
    status: "active",
    priceId: "price_completo",
    currentPeriodStart: null,
    currentPeriodEnd: 1_780_000_000,
    endedAt: null,
    latestInvoiceId: "in_7",
    latestInvoicePaid: false,
    metadataUserId: "11111111-1111-4111-8111-111111111111",
  });
});

test("snapshot: ids puros, metadata ausente e sem itens viram null", () => {
  const snapshot = snapshotOf(sample({ customer: "cus_2", latest_invoice: null, metadata: null, items: { data: [] } }));
  assert.equal(snapshot.customerId, "cus_2");
  assert.equal(snapshot.latestInvoiceId, null);
  assert.equal(snapshot.metadataUserId, null);
  assert.equal(snapshot.priceId, null);
  assert.equal(snapshot.currentPeriodEnd, null);
});

test("idOf: string, objeto com id, null e undefined", () => {
  assert.equal(idOf("in_1"), "in_1");
  assert.equal(idOf({ id: "in_2" }), "in_2");
  assert.equal(idOf(null), null);
  assert.equal(idOf(undefined), null);
});

test("terminada e viva: cancelada, incomplete_expired e com ended_at são terminadas; incomplete não é viva", () => {
  const table: Array<[string, Partial<ReturnType<typeof snapshotOf>>, boolean, boolean]> = [
    ["active", {}, false, true],
    ["trialing", {}, false, true],
    ["past_due", {}, false, true],
    ["unpaid", {}, false, true],
    ["incomplete", {}, false, false],
    ["canceled", { endedAt: 1 }, true, false],
    ["incomplete_expired", {}, true, false],
    ["active", { endedAt: 1 }, true, false],
  ];
  for (const [status, extra, ended, live] of table) {
    const snapshot = { ...snapshotOf(sample({ status })), ...extra };
    assert.equal(isEnded(snapshot), ended, `${status} ended`);
    assert.equal(isLive(snapshot), live, `${status} live`);
  }
});

// ---------------------------------------------------------------------------
// Porta sobre o cliente (cliente falso, sem rede)
// ---------------------------------------------------------------------------

/** Cliente falso com só o que a porta usa. As chamadas ficam registradas. */
function fakeClient(options: {
  paymentIntent?: string | null;
  payments?: Array<{ invoice: string | { id: string } }>;
  invoices?: Record<string, { subscription?: string | null }>;
}) {
  const calls: Array<{ method: string; args: unknown }> = [];
  const value = {
    charges: {
      async retrieve(id: string) {
        calls.push({ method: "charges.retrieve", args: id });
        const paymentIntent = options.paymentIntent === undefined ? `pi_${id}` : options.paymentIntent;
        return { id, payment_intent: paymentIntent };
      },
    },
    invoicePayments: {
      async list(params: unknown) {
        calls.push({ method: "invoicePayments.list", args: params });
        return { data: options.payments ?? [] };
      },
    },
    invoices: {
      async retrieve(id: string) {
        calls.push({ method: "invoices.retrieve", args: id });
        const found = options.invoices?.[id];
        return {
          id,
          parent:
            found?.subscription === undefined || found.subscription === null
              ? null
              : { type: "subscription_details", subscription_details: { subscription: found.subscription } },
        };
      },
    },
    subscriptions: {
      async retrieve(id: string, params?: { expand?: string[] }) {
        calls.push({ method: "subscriptions.retrieve", args: { id, ...params } });
        // Como a API: a fatura só vem como objeto quando pedida em expand.
        const expanded = params?.expand?.includes("latest_invoice");
        return sample({ id, latest_invoice: expanded ? { id: "in_7", status: "paid" } : "in_7" });
      },
    },
  };
  return { client: value as unknown as Stripe, calls };
}

test("cobrança -> fatura paga -> assinatura: a fatura com assinatura é a escolhida", async () => {
  const { client: fake, calls } = fakeClient({
    payments: [{ invoice: "in_avulsa" }, { invoice: { id: "in_1" } }],
    invoices: { in_avulsa: { subscription: null }, in_1: { subscription: "sub_1" } },
  });
  const port = createStripeBillingPort(fake);

  assert.deepEqual(await port.chargeSubscription("ch_1"), { invoiceId: "in_1", subscriptionId: "sub_1" });
  assert.deepEqual(calls[1], {
    method: "invoicePayments.list",
    args: { payment: { type: "payment_intent", payment_intent: "pi_ch_1" }, status: "paid", limit: 10 },
  });
});

test("cobrança sem intenção de pagamento, ou sem fatura de assinatura: null", async () => {
  const noIntent = createStripeBillingPort(fakeClient({ paymentIntent: null }).client);
  assert.equal(await noIntent.chargeSubscription("ch_1"), null);

  const avulsa = createStripeBillingPort(
    fakeClient({ payments: [{ invoice: "in_9" }], invoices: { in_9: { subscription: null } } }).client,
  );
  assert.equal(await avulsa.chargeSubscription("ch_1"), null);
});

test("snapshot: latestInvoicePaid só com a fatura expandida e status paid", () => {
  for (const [latest_invoice, paid] of [
    [{ id: "in_1", status: "paid" }, true],
    [{ id: "in_1", status: "open" }, false],
    [{ id: "in_1", status: "draft" }, false],
    [{ id: "in_1", status: "void" }, false],
    [{ id: "in_1", status: "uncollectible" }, false],
    [{ id: "in_1", status: null }, false],
    [{ id: "in_1" }, false],
    ["in_1", false],
    [null, false],
  ] as const) {
    assert.equal(snapshotOf(sample({ latest_invoice })).latestInvoicePaid, paid, JSON.stringify(latest_invoice));
  }
});

test("retrieveSubscription: devolve o snapshot da API, com a fatura expandida", async () => {
  const { client: fake, calls } = fakeClient({});
  const port = createStripeBillingPort(fake);
  const snapshot = await port.retrieveSubscription("sub_9");
  assert.equal(snapshot.id, "sub_9");
  assert.equal(snapshot.priceId, "price_completo");
  assert.equal(snapshot.latestInvoicePaid, true);
  assert.deepEqual(calls[0].args, { id: "sub_9", expand: ["latest_invoice"] });
});

test("hasLiveSubscription: lê todas as páginas e acha a viva; só terminadas ou incomplete, não", async () => {
  const pages = (subs: SubscriptionLike[]) => ({
    subscriptions: {
      list: () =>
        (async function* () {
          for (const sub of subs) yield sub;
        })(),
    },
  });

  const onlyEnded = pages([sample({ status: "canceled", ended_at: 1 }), sample({ id: "sub_2", status: "incomplete" })]);
  assert.equal(await hasLiveSubscription(onlyEnded as unknown as Stripe, "cus_1"), false);

  const withLive = pages([sample({ status: "canceled", ended_at: 1 }), sample({ id: "sub_3", status: "past_due" })]);
  assert.equal(await hasLiveSubscription(withLive as unknown as Stripe, "cus_1"), true);
});
