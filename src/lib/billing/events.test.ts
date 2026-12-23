import assert from "node:assert/strict";
import test from "node:test";

import { parseWebhookBody, readLimitedBody } from "./events.ts";

const enc = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

const SUB_ID = "5f6e7d8c-0000-4000-8000-000000000001";

test("events: order_approved do vetor oficial gera a chave order_id:tipo", () => {
  const event = parseWebhookBody(
    enc({
      order_id: "9b1c2d3e-0000-4000-8000-000000000001",
      order_status: "paid",
      webhook_event_type: "order_approved",
    }),
  );
  assert.ok(event);
  assert.equal(
    event.eventKey,
    "9b1c2d3e-0000-4000-8000-000000000001:order_approved",
  );
  assert.equal(event.subscriptionKey, "9b1c2d3e-0000-4000-8000-000000000001");
  assert.equal(event.hasSubscription, false);
  assert.equal(event.planId, null);
});

test("events: renovação com Subscription traz plano, acesso, e-mail e sck", () => {
  const event = parseWebhookBody(
    enc({
      order_id: "9b1c2d3e-0000-4000-8000-000000000002",
      order_status: "paid",
      webhook_event_type: "subscription_renewed",
      subscription_id: SUB_ID,
      Customer: { email: "  Ana@Example.COM ", cpf: "00000000000", mobile: "+5511999999999" },
      TrackingParameters: { sck: " 11111111-2222-4333-8444-555555555555 " },
      Subscription: {
        id: SUB_ID,
        status: "active",
        plan: { id: "plano-completo", name: "Completo", frequency: "monthly", qty_charges: 0 },
        customer_access: { has_access: true, active_period: true, access_until: "2027-01-20T03:00:00.000Z" },
      },
    }),
  );
  assert.ok(event);
  assert.equal(event.eventKey, "9b1c2d3e-0000-4000-8000-000000000002:subscription_renewed");
  assert.equal(event.subscriptionKey, SUB_ID);
  assert.equal(event.hasSubscription, true);
  assert.equal(event.planId, "plano-completo");
  assert.equal(event.accessUntil, "2027-01-20T03:00:00.000Z");
  assert.equal(event.email, "ana@example.com");
  assert.equal(event.sck, "11111111-2222-4333-8444-555555555555");
});

test("events: sem customer_access, a data de acesso vem de next_payment", () => {
  const event = parseWebhookBody(
    enc({
      order_id: "o-1",
      order_status: "refused",
      webhook_event_type: "subscription_late",
      subscription_id: SUB_ID,
      Subscription: { id: SUB_ID, status: "waiting_payment", next_payment: "2026-12-30T03:00:00.000Z" },
    }),
  );
  assert.ok(event);
  assert.equal(event.accessUntil, "2026-12-30T03:00:00.000Z");
});

test("events: subscriptionKey cai para Subscription.id e depois para order_id", () => {
  const viaSubscription = parseWebhookBody(
    enc({
      order_id: "o-2",
      webhook_event_type: "subscription_canceled",
      Subscription: { id: SUB_ID, status: "canceled" },
    }),
  );
  assert.equal(viaSubscription?.subscriptionKey, SUB_ID);

  const viaOrder = parseWebhookBody(
    enc({ order_id: "o-3", webhook_event_type: "order_refunded" }),
  );
  assert.equal(viaOrder?.subscriptionKey, "o-3");
});

test("events: troca de plano usa plan_change.id:status e o plano novo", () => {
  const event = parseWebhookBody(
    enc({
      order_id: null,
      webhook_event_type: "subscription_plan_changed",
      subscription_id: SUB_ID,
      plan_change: { id: "pc-1", status: "applied", new_plan: { id: "plano-completo" } },
      Subscription: { id: SUB_ID, status: "active", plan: { id: "plano-completo" } },
    }),
  );
  assert.ok(event);
  assert.equal(event.eventKey, "pc-1:applied");
  assert.equal(event.orderId, null);
  assert.equal(event.planId, "plano-completo");
  assert.equal(event.planChangeStatus, "applied");
});

test("events: chargeback e estorno geram a chave de pedido", () => {
  const chargeback = parseWebhookBody(
    enc({ order_id: "o-9", order_status: "chargedback", webhook_event_type: "chargeback" }),
  );
  assert.equal(chargeback?.eventKey, "o-9:chargeback");
});

test("events: entrada inválida devolve null (JSON, UTF-8, formato e chave)", () => {
  const cases: Uint8Array[] = [
    new TextEncoder().encode("{não é json"),
    new Uint8Array([0x7b, 0xff, 0x7d]), // UTF-8 inválido dentro de um objeto
    enc([1, 2, 3]),
    enc("texto"),
    enc({ order_id: "o-1" }), // sem webhook_event_type
    enc({ webhook_event_type: "order_approved" }), // sem order_id
    enc({ webhook_event_type: "subscription_plan_changed", order_id: null }), // sem plan_change
    enc({ order_id: "", webhook_event_type: "order_approved" }),
  ];
  for (const raw of cases) {
    assert.equal(parseWebhookBody(raw), null);
  }
});

test("events: campos desconhecidos do payload são ignorados", () => {
  const event = parseWebhookBody(
    enc({
      order_id: "o-4",
      webhook_event_type: "order_approved",
      Commissions: { my_commission: 2151 },
      anything: { deep: true },
    }),
  );
  assert.equal(event?.eventKey, "o-4:order_approved");
});

test("readLimitedBody: corpo dentro do limite é devolvido inteiro", async () => {
  const request = new Request("https://example.test/hook", {
    method: "POST",
    body: "abcdef",
  });
  const body = await readLimitedBody(request, 6);
  assert.ok(body);
  assert.equal(new TextDecoder().decode(body), "abcdef");
});

test("readLimitedBody: Content-Length acima do limite recusa sem ler", async () => {
  const request = new Request("https://example.test/hook", {
    method: "POST",
    headers: { "content-length": "100" },
    body: "x".repeat(100),
  });
  assert.equal(await readLimitedBody(request, 10), null);
});

test("readLimitedBody: corpo em stream acima do limite é recusado ao passar do limite", async () => {
  const chunk = new TextEncoder().encode("x".repeat(8));
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(chunk);
      controller.enqueue(chunk);
      controller.enqueue(chunk);
      controller.close();
    },
  });
  // Sem Content-Length: o limite só aparece ao somar os pedaços.
  const request = new Request("https://example.test/hook", {
    method: "POST",
    body: stream,
    duplex: "half",
  } as RequestInit);
  assert.equal(await readLimitedBody(request, 20), null);
});

test("readLimitedBody: corpo de exatamente o limite passa", async () => {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("abcd"));
      controller.close();
    },
  });
  const request = new Request("https://example.test/hook", {
    method: "POST",
    body: stream,
    duplex: "half",
  } as RequestInit);
  const body = await readLimitedBody(request, 4);
  assert.ok(body);
  assert.equal(body.byteLength, 4);
});
