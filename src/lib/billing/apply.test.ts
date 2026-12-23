import assert from "node:assert/strict";
import test from "node:test";

import {
  type BillingStore,
  BillingConflictError,
  GrantGapError,
  type ProcessDeps,
  processKiwifyEvent,
  reduceSubscription,
  type RecordEventInput,
  type SubscriptionRow,
} from "./apply.ts";
import { parseWebhookBody, type NormalizedEvent } from "./events.ts";
import { currentAccess } from "./plans.ts";
import type { SaleLookup } from "./sales.ts";

const NOW = new Date("2026-12-22T12:00:00.000Z");
const U_OLD = "2027-01-20T03:00:00.000Z";
const U_NEW = "2027-02-20T03:00:00.000Z";
const U_EARLY = "2026-12-01T03:00:00.000Z";
const SUB = "5f6e7d8c-0000-4000-8000-000000000001";
const USER = "11111111-2222-4333-8444-555555555555";
const PLAN_C = "plano-completo";
const PLAN_E = "plano-essencial";
const PLAN_IDS = { essencial: PLAN_E, completo: PLAN_C };

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

type Opts = {
  plan?: string;
  email?: string | null;
  sck?: string | null;
  status?: string;
};

/** Evento de assinatura (renovação, atraso, cancelamento) com Subscription. */
function subEvent(type: string, order: string, until: string | null, opts: Opts = {}): Record<string, unknown> {
  return {
    order_id: order,
    order_status: opts.status ?? "paid",
    webhook_event_type: type,
    subscription_id: SUB,
    Customer: opts.email === undefined ? { email: "Ana@Example.com" } : opts.email === null ? {} : { email: opts.email },
    TrackingParameters: { sck: opts.sck ?? null },
    Subscription: {
      id: SUB,
      status: "active",
      plan: { id: opts.plan ?? PLAN_C, name: "Completo", frequency: "monthly", qty_charges: 0 },
      customer_access: { has_access: true, active_period: true, access_until: until },
    },
  };
}

/**
 * Estorno ou chargeback de um pedido. Por padrão traz subscription_id, como
 * uma cobrança de assinatura. `standalone` simula um pedido sem assinatura
 * (o payload pode não trazer o id: ver o caso de teste correspondente).
 */
function revokeEvent(
  type: "order_refunded" | "chargeback",
  order: string,
  standalone = false,
): Record<string, unknown> {
  return {
    order_id: order,
    order_status: type === "order_refunded" ? "refunded" : "chargedback",
    webhook_event_type: type,
    ...(standalone ? {} : { subscription_id: SUB }),
  };
}

type PlanChangeOpts = {
  /** customer_access.access_until do payload (null: ausente). */
  until?: string | null;
  /** next_payment do payload, usado quando customer_access não traz a data. */
  nextPayment?: string;
};

function planChangeEvent(
  status: "scheduled" | "applied",
  planId: string,
  planChangeId = "pc-1",
  opts: PlanChangeOpts = {},
): Record<string, unknown> {
  const until = opts.until === undefined ? U_OLD : opts.until;
  const access = until === null ? {} : { customer_access: { has_access: true, active_period: true, access_until: until } };
  return {
    order_id: null,
    webhook_event_type: "subscription_plan_changed",
    subscription_id: SUB,
    plan_change: { id: planChangeId, status, new_plan: { id: planId } },
    Subscription: {
      id: SUB,
      status: "active",
      plan: { id: planId, name: "x", frequency: "monthly", qty_charges: 0 },
      ...access,
      ...(opts.nextPayment ? { next_payment: opts.nextPayment } : {}),
    },
  };
}

function eventOf(body: Record<string, unknown>): NormalizedEvent {
  const event = parseWebhookBody(new TextEncoder().encode(JSON.stringify(body)));
  assert.ok(event, "fixture de evento inválido");
  return event;
}

// ---------------------------------------------------------------------------
// Memory store: implementa a porta BillingStore com ordem e conflitos controláveis
// ---------------------------------------------------------------------------

type MemoryOptions = {
  /** Quantas próximas atualizações devolvem "conflict" antes de aceitar. */
  conflictUpdates?: number;
  /** Erro lançado na próxima atualização (falha de banco). */
  updateError?: Error;
  users?: string[];
};

function memoryStore(options: MemoryOptions = {}) {
  const subs = new Map<string, SubscriptionRow>();
  const events = new Map<string, RecordEventInput>();
  const log: string[] = [];
  let clock = 0;
  let conflictsLeft = options.conflictUpdates ?? 0;
  let updateError = options.updateError;
  const users = new Set(options.users ?? []);
  const stamp = () => String(++clock).padStart(9, "0");

  const store: BillingStore = {
    async hasEvent(eventKey) {
      return events.has(eventKey);
    },
    async findSubscription(key) {
      const row = subs.get(key);
      return row ? { ...row, revoked_order_ids: [...row.revoked_order_ids] } : null;
    },
    async findSubscriptionsByOrderId(orderId) {
      return [...subs.values()]
        .filter((row) => row.order_id === orderId)
        .map((row) => ({ ...row, revoked_order_ids: [...row.revoked_order_ids] }));
    },
    async insertSubscription(row) {
      log.push("insert");
      if (subs.has(row.subscription_key)) return "conflict";
      subs.set(row.subscription_key, { ...row, updated_at: stamp() });
      return "inserted";
    },
    async updateSubscription(key, expected, row) {
      log.push("update");
      if (updateError) {
        const error = updateError;
        updateError = undefined;
        throw error;
      }
      const current = subs.get(key);
      if (conflictsLeft > 0) {
        conflictsLeft -= 1;
        return "conflict";
      }
      if (!current || current.updated_at !== expected) return "conflict";
      subs.set(key, { ...row, updated_at: stamp() });
      return "updated";
    },
    async recordEvent(event) {
      log.push("record");
      if (events.has(event.eventKey)) return "duplicate";
      events.set(event.eventKey, event);
      return "inserted";
    },
    async userExists(id) {
      return users.has(id);
    },
  };
  return { store, subs, events, log };
}

function harness(options: { store?: MemoryOptions; sales?: SaleLookup | null; planIds?: ProcessDeps["planIds"] } = {}) {
  const memory = memoryStore(options.store);
  const deps: ProcessDeps = {
    store: memory.store,
    sales: options.sales === undefined || options.sales === null ? null : { lookupSale: options.sales },
    planIds: options.planIds ?? PLAN_IDS,
    now: () => NOW,
  };
  const run = (body: Record<string, unknown>) => processKiwifyEvent(deps, eventOf(body));
  return { ...memory, deps, run };
}

const row = (subs: Map<string, SubscriptionRow>) => subs.get(SUB);

function access(subs: Map<string, SubscriptionRow>) {
  const current = row(subs);
  return currentAccess(current ? [current] : [], NOW);
}

// ---------------------------------------------------------------------------
// Pure reducer
// ---------------------------------------------------------------------------

const CTX = { now: NOW, planIds: PLAN_IDS, saleRevoked: false, linkUserId: null };

test("reducer: order_approved sem Subscription não muda assinatura", () => {
  const event = eventOf({ order_id: "o-1", webhook_event_type: "order_approved" });
  assert.equal(reduceSubscription(null, event, CTX), null);
});

test("reducer: aprovação com plano desconhecido não concede nem troca plano", () => {
  const event = eventOf(subEvent("subscription_renewed", "o-1", U_NEW, { plan: "desconhecido" }));
  assert.equal(reduceSubscription(null, event, CTX), null);
});

test("reducer: pedido aprovado e e-mail do payload entram com minúsculas", () => {
  const event = eventOf(subEvent("subscription_renewed", "o-1", U_NEW, { email: "Ana@Example.com" }));
  const next = reduceSubscription(null, event, CTX);
  assert.ok(next);
  assert.equal(next.status, "active");
  assert.equal(next.plan, "completo");
  assert.equal(next.access_until, U_NEW);
  assert.equal(next.email, "ana@example.com");
  assert.equal(next.order_id, "o-1");
});

// ---------------------------------------------------------------------------
// Eventos e ordem de chegada
// ---------------------------------------------------------------------------

test("vetor oficial: order_approved sem assinatura é ignorado e não grava o evento (F1)", async () => {
  const h = harness();
  const outcome = await h.run({
    order_id: "9b1c2d3e-0000-4000-8000-000000000001",
    order_status: "paid",
    webhook_event_type: "order_approved",
  });
  assert.equal(outcome, "ignored");
  assert.equal(h.subs.size, 0);
  assert.equal(h.events.size, 0, "não pode ficar dedupado: a entrega seguinte precisa poder processar");
});

test("cada evento de assinatura cria ou altera a linha como o brief manda", async () => {
  const h = harness();

  await h.run(subEvent("subscription_renewed", "o-1", U_OLD));
  assert.equal(row(h.subs)?.status, "active");
  assert.equal(row(h.subs)?.plan, "completo");
  assert.equal(access(h.subs).plan, "completo");

  await h.run(subEvent("subscription_late", "o-2", U_OLD));
  assert.equal(row(h.subs)?.status, "late");
  assert.equal(access(h.subs).late, true, "atraso ainda mantém acesso até access_until");

  await h.run(subEvent("subscription_canceled", "o-2", U_NEW));
  assert.equal(row(h.subs)?.status, "canceled");
  assert.equal(row(h.subs)?.access_until, U_OLD, "cancelamento não aumenta access_until");

  await h.run(revokeEvent("order_refunded", "o-1"));
  assert.equal(row(h.subs)?.status, "refunded");
  assert.equal(access(h.subs).plan, null, "estorno corta o acesso na hora");
  assert.deepEqual(row(h.subs)?.revoked_order_ids, ["o-1"]);
});

test("chargeback depois canceled: continua em chargeback e sem acesso", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-1", U_OLD));
  await h.run(revokeEvent("chargeback", "o-1"));
  await h.run(subEvent("subscription_canceled", "o-1", U_OLD));

  assert.equal(row(h.subs)?.status, "chargeback");
  assert.equal(access(h.subs).plan, null);
  assert.deepEqual(row(h.subs)?.revoked_order_ids, ["o-1"]);
});

test("canceled depois chargeback: mesma situação final", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-1", U_OLD));
  await h.run(subEvent("subscription_canceled", "o-1", U_OLD));
  await h.run(revokeEvent("chargeback", "o-1"));

  assert.equal(row(h.subs)?.status, "chargeback");
  assert.equal(access(h.subs).plan, null);
});

test("late depois renewed: fica active com o access_until da renovação", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-1", U_EARLY));
  await h.run(subEvent("subscription_late", "o-2", U_EARLY)); // falha da cobrança do período atual
  await h.run(subEvent("subscription_renewed", "o-2", U_NEW)); // renovação paga

  assert.equal(row(h.subs)?.status, "active");
  assert.equal(row(h.subs)?.access_until, U_NEW);
});

test("renewed depois late (evento velho): não rebaixa para late", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-1", U_EARLY));
  await h.run(subEvent("subscription_renewed", "o-2", U_NEW));
  const outcome = await h.run(subEvent("subscription_late", "o-2", U_EARLY));

  assert.equal(outcome, "processed", "o evento velho é gravado, sem efeito");
  assert.equal(row(h.subs)?.status, "active");
  assert.equal(row(h.subs)?.access_until, U_NEW);
});

test("ordem trocada dá o mesmo estado final: renewed e late nos dois sentidos", async () => {
  const forward = harness();
  await forward.run(subEvent("subscription_renewed", "o-1", U_EARLY));
  await forward.run(subEvent("subscription_late", "o-2", U_EARLY));
  await forward.run(subEvent("subscription_renewed", "o-2", U_NEW));

  const backward = harness();
  await backward.run(subEvent("subscription_renewed", "o-1", U_EARLY));
  await backward.run(subEvent("subscription_renewed", "o-2", U_NEW));
  await backward.run(subEvent("subscription_late", "o-2", U_EARLY));

  assert.equal(row(forward.subs)?.status, "active");
  assert.equal(row(backward.subs)?.status, "active");
  assert.equal(row(forward.subs)?.access_until, row(backward.subs)?.access_until);
});

test("todas as ordens de chargeback, canceled e renewed chegam ao mesmo estado", async () => {
  const events = [
    subEvent("subscription_renewed", "o-1", U_OLD),
    revokeEvent("chargeback", "o-1"),
    subEvent("subscription_canceled", "o-1", U_OLD),
  ];
  const permutations = [
    [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0],
  ];
  for (const order of permutations) {
    const h = harness();
    for (const index of order) await h.run(events[index]);
    assert.equal(row(h.subs)?.status, "chargeback", `ordem ${order.join(",")}`);
    assert.equal(access(h.subs).plan, null, `ordem ${order.join(",")} deu acesso`);
    assert.deepEqual(row(h.subs)?.revoked_order_ids, ["o-1"], `ordem ${order.join(",")}`);
  }
});

test("canceled não aumenta access_until, mas define quando estava vazio", async () => {
  const h = harness();
  await h.run(subEvent("subscription_canceled", "o-1", U_OLD));
  assert.equal(row(h.subs)?.access_until, U_OLD, "sem linha, define a partir do payload");

  await h.run(subEvent("subscription_canceled", "o-1", U_NEW));
  assert.equal(row(h.subs)?.access_until, U_OLD, "com access_until já definido, não aumenta");
});

test("renovação depois de estorno com pedido novo reativa com o novo access_until, não o máximo", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-1", U_NEW));
  await h.run(revokeEvent("order_refunded", "o-1"));
  await h.run(subEvent("subscription_renewed", "o-2", U_EARLY));

  assert.equal(row(h.subs)?.status, "active");
  assert.equal(row(h.subs)?.access_until, U_EARLY, "devia ser o novo, e não o máximo");
  assert.deepEqual(row(h.subs)?.revoked_order_ids, ["o-1"]);
});

test("aprovação de pedido já estornado é ignorada (com chave diferente da renovação)", async () => {
  // Se o mesmo evento chegasse de novo (subscription_renewed de o-1), a
  // deduplicação por event_key o barraria antes do redutor. Por isso o caso
  // usa order_approved, uma chave diferente, e quem barra é a lista de pedidos
  // revogados.
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-1", U_OLD));
  await h.run(revokeEvent("order_refunded", "o-1"));

  const outcome = await h.run(subEvent("order_approved", "o-1", U_NEW));
  assert.equal(outcome, "processed", "a chave é nova, então não é duplicado");
  assert.equal(row(h.subs)?.status, "refunded");
  assert.equal(access(h.subs).plan, null);
});

test("late nunca reativa linha revogada", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-1", U_OLD));
  await h.run(revokeEvent("chargeback", "o-1"));
  await h.run(subEvent("subscription_late", "o-2", U_NEW));
  assert.equal(row(h.subs)?.status, "chargeback");
});

test("estorno sem linha cria a linha já revogada", async () => {
  const h = harness();
  await h.run(revokeEvent("order_refunded", "o-7", true));
  const created = h.subs.get("o-7");
  assert.equal(created?.status, "refunded");
  assert.deepEqual(created?.revoked_order_ids, ["o-7"]);
  assert.equal(created?.access_until, NOW.toISOString());
});

test("estorno sem subscription_id também revoga a assinatura cujo último pedido é o estornado", async () => {
  // Antes (relatório anterior) a assinatura ficava ativa. A correção 2 revoga a
  // linha cujo order_id é o pedido estornado, mesmo sem subscription_id no payload.
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-1", U_OLD));
  await h.run(revokeEvent("order_refunded", "o-1", true));
  assert.equal(h.subs.get("o-1")?.status, "refunded");
  assert.equal(row(h.subs)?.status, "refunded");
  assert.equal(access(h.subs).plan, null);
});

test("troca de plano: só a aplicada muda o plano, e não reativa revogada", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-1", U_OLD, { plan: PLAN_E }));
  assert.equal(row(h.subs)?.plan, "essencial");

  await h.run(planChangeEvent("scheduled", PLAN_C));
  assert.equal(row(h.subs)?.plan, "essencial", "agendada não troca");

  await h.run(planChangeEvent("applied", PLAN_C));
  assert.equal(row(h.subs)?.plan, "completo");

  await h.run(revokeEvent("chargeback", "o-1"));
  await h.run(planChangeEvent("applied", PLAN_E, "pc-2"));
  assert.equal(row(h.subs)?.status, "chargeback", "troca não reativa");
  assert.equal(access(h.subs).plan, null);
});

test("plano ausente ou desconhecido no ambiente não concede acesso e falha sem gravar (F1)", async () => {
  const unknownPlan = harness();
  await assert.rejects(
    () => unknownPlan.run(subEvent("subscription_renewed", "o-1", U_NEW, { plan: "outro" })),
    (error) => error instanceof GrantGapError && error.message === "subscription_renewed: plan_unresolved",
  );
  assert.equal(unknownPlan.subs.size, 0);
  assert.equal(unknownPlan.events.size, 0);

  const noEnv = harness({ planIds: {} });
  await assert.rejects(
    () => noEnv.run(subEvent("subscription_renewed", "o-1", U_NEW)),
    (error) => error instanceof GrantGapError && error.gap === "plan_unresolved",
  );
  assert.equal(noEnv.subs.size, 0);
  assert.equal(noEnv.events.size, 0);
});

test("evento já processado não faz efeito de novo", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-1", U_OLD));
  const before = row(h.subs)?.updated_at;
  const outcome = await h.run(subEvent("subscription_renewed", "o-1", U_OLD));

  assert.equal(outcome, "duplicate");
  assert.equal(row(h.subs)?.updated_at, before, "a linha não pode ser reescrita");
  assert.equal(h.events.size, 1);
});

test("a linha é gravada antes do evento (ordem do brief)", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-1", U_OLD));
  assert.deepEqual(h.log, ["insert", "record"]);
});

// ---------------------------------------------------------------------------
// Vínculo: sck, e-mail, consulta à API
// ---------------------------------------------------------------------------

test("sck de usuário existente vincula; sck inválido ou inexistente não", async () => {
  const linked = harness({ store: { users: [USER] } });
  await linked.run(subEvent("subscription_renewed", "o-1", U_OLD, { sck: USER }));
  assert.equal(row(linked.subs)?.user_id, USER);

  const notUuid = harness({ store: { users: [USER] } });
  await notUuid.run(subEvent("subscription_renewed", "o-1", U_OLD, { sck: "nao-e-uuid" }));
  assert.equal(row(notUuid.subs)?.user_id, null);

  const unknownUser = harness({ store: { users: [] } });
  await unknownUser.run(subEvent("subscription_renewed", "o-1", U_OLD, { sck: USER }));
  assert.equal(row(unknownUser.subs)?.user_id, null);
});

test("user_id já preenchido nunca é apagado por evento sem sck", async () => {
  const h = harness({ store: { users: [USER] } });
  await h.run(subEvent("subscription_renewed", "o-1", U_OLD, { sck: USER }));
  await h.run(subEvent("subscription_late", "o-2", U_OLD, { sck: null }));
  assert.equal(row(h.subs)?.user_id, USER);
});

test("sem sck nem e-mail no payload, consulta a venda; falha da API segue sem ela", async () => {
  const seen: string[] = [];
  const failing = harness({
    sales: async (orderId) => {
      seen.push(orderId);
      return null;
    },
  });
  const outcome = await failing.run(subEvent("subscription_renewed", "o-1", U_OLD, { email: null, sck: null }));
  assert.equal(outcome, "processed");
  assert.deepEqual(seen, ["o-1"]);
  assert.equal(row(failing.subs)?.status, "active", "a falha da API não impede o processamento");
  assert.equal(row(failing.subs)?.email, null);
});

test("venda consultada estornada ou em chargeback não concede", async () => {
  for (const status of ["refunded", "chargedback"]) {
    const h = harness({
      sales: async () => ({ status, sck: null, email: "ana@example.com" }),
    });
    await h.run(subEvent("subscription_renewed", "o-1", U_NEW, { email: null, sck: null }));
    assert.equal(h.subs.size, 0, `concedeu com venda ${status}`);
  }
});

test("venda consultada paga completa e-mail e sck que faltavam", async () => {
  const h = harness({
    store: { users: [USER] },
    sales: async () => ({ status: "paid", sck: USER, email: "ana@example.com" }),
  });
  await h.run(subEvent("subscription_renewed", "o-1", U_NEW, { email: null, sck: null }));
  assert.equal(row(h.subs)?.email, "ana@example.com");
  assert.equal(row(h.subs)?.user_id, USER);
});

// ---------------------------------------------------------------------------
// Concorrência e falhas
// ---------------------------------------------------------------------------

test("conflito de concorrência: relê e repete, e aplica uma vez", async () => {
  const h = harness({ store: { conflictUpdates: 1 } });
  await h.run(subEvent("subscription_renewed", "o-1", U_OLD));
  await h.run(subEvent("subscription_late", "o-2", U_OLD));

  // Primeiro update da segunda entrega devolve conflito, a repetição grava.
  assert.equal(row(h.subs)?.status, "late");
  assert.equal(h.events.size, 2);
});

test("três conflitos seguidos: erro (a rota responde 500) e o evento não é gravado", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-1", U_OLD)); // cria a linha
  h.store.updateSubscription = async () => "conflict" as const; // toda gravação conflita

  await assert.rejects(
    () => h.run(subEvent("subscription_late", "o-2", U_OLD)),
    BillingConflictError,
  );
  assert.equal(h.events.has("o-2:subscription_late"), false, "o evento não pode ser gravado");
});

test("falha de banco na gravação propaga e não grava o evento", async () => {
  const h = harness({ store: { updateError: new Error("connection reset") } });
  await h.run(subEvent("subscription_renewed", "o-1", U_OLD)); // insert, sem erro
  await assert.rejects(
    () => h.run(subEvent("subscription_late", "o-2", U_OLD)), // update: falha
    /connection reset/,
  );
  assert.equal(h.events.size, 1, "só o primeiro evento foi gravado");
});

test("6 permutações de renewed, late e renewed seguinte chegam ao mesmo acesso", async () => {
  const events = [
    subEvent("subscription_renewed", "o-1", U_EARLY),
    subEvent("subscription_late", "o-2", U_EARLY),
    subEvent("subscription_renewed", "o-2", U_NEW),
  ];
  const permutations = [
    [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0],
  ];
  for (const order of permutations) {
    const h = harness();
    for (const index of order) await h.run(events[index]);
    const current = access(h.subs);
    assert.equal(current.plan, "completo", `ordem ${order.join(",")}`);
    assert.equal(current.accessUntil, U_NEW, `ordem ${order.join(",")}`);
    assert.equal(row(h.subs)?.status, "active", `ordem ${order.join(",")}`);
  }
});

// ---------------------------------------------------------------------------
// Correções (brief build-2-20261222T214544): troca de plano estende o acesso,
// estorno revoga também a linha do pedido, consulta em toda aprovação/renovação.
// ---------------------------------------------------------------------------

test("troca aplicada estende access_until até o maior entre o atual e o do payload", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-1", U_OLD, { plan: PLAN_E }));
  await h.run(planChangeEvent("applied", PLAN_C, "pc-1", { until: U_NEW }));

  assert.equal(row(h.subs)?.plan, "completo");
  assert.equal(row(h.subs)?.access_until, U_NEW, "upgrade com cobrança devia estender o acesso");
});

test("controle da troca: payload com access_until menor mantém o atual (máximo)", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-1", U_NEW, { plan: PLAN_E }));
  await h.run(planChangeEvent("applied", PLAN_C, "pc-1", { until: U_OLD }));

  assert.equal(row(h.subs)?.plan, "completo");
  assert.equal(row(h.subs)?.access_until, U_NEW);
});

test("troca sem customer_access usa next_payment do payload", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-1", U_OLD, { plan: PLAN_E }));
  await h.run(planChangeEvent("applied", PLAN_C, "pc-1", { until: null, nextPayment: U_NEW }));

  assert.equal(row(h.subs)?.access_until, U_NEW);
});

test("troca aplicada em linha revogada troca só o plano: não reativa nem estende", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-1", U_OLD, { plan: PLAN_E }));
  await h.run(revokeEvent("chargeback", "o-1"));
  await h.run(planChangeEvent("applied", PLAN_C, "pc-1", { until: U_NEW }));

  assert.equal(row(h.subs)?.status, "chargeback");
  assert.equal(row(h.subs)?.plan, "completo");
  assert.equal(row(h.subs)?.access_until, NOW.toISOString(), "a data da revogação não pode ser estendida");
  assert.equal(access(h.subs).plan, null);
});

test("estorno pelo pedido revoga também a assinatura cujo último pedido é o estornado", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-2", U_NEW)); // assinatura SUB, último pedido o-2
  // Estorno sem subscription_id: a linha do evento é a do próprio pedido (o-2).
  await h.run(revokeEvent("order_refunded", "o-2", true));

  assert.equal(h.subs.get("o-2")?.status, "refunded");
  assert.equal(row(h.subs)?.status, "refunded", "a assinatura ficou ativa depois do estorno");
  assert.equal(access(h.subs).plan, null);
  assert.deepEqual(row(h.subs)?.revoked_order_ids, ["o-2"]);

  const activeOnOrder = [...h.subs.values()].filter(
    (r) => r.order_id === "o-2" && r.status !== "refunded" && r.status !== "chargeback",
  );
  assert.equal(activeOnOrder.length, 0, "sobrou linha ativa do pedido estornado");
});

test("controle do estorno: pedido que não é o último de nenhuma linha não mexe na assinatura", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-2", U_NEW));
  await h.run(revokeEvent("order_refunded", "o-9", true));

  assert.equal(row(h.subs)?.status, "active");
  assert.equal(row(h.subs)?.access_until, U_NEW);
  assert.equal(h.subs.get("o-9")?.status, "refunded");
});

test("controle do estorno: linha já cuberta pelo subscription_id é escrita uma vez só", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-2", U_NEW));
  const updatesBefore = h.log.filter((entry) => entry === "update").length;
  await h.run(revokeEvent("order_refunded", "o-2"));

  assert.equal(row(h.subs)?.status, "refunded");
  assert.equal(h.log.filter((entry) => entry === "update").length - updatesBefore, 1);
});

test("falha na linha secundária: erro e evento não gravado; a reentrega converge", async () => {
  const h = harness();
  await h.run(subEvent("subscription_renewed", "o-2", U_NEW));

  const original = h.store.updateSubscription;
  let failOnce = true;
  h.store.updateSubscription = async (key, expected, next) => {
    if (key === SUB && failOnce) {
      failOnce = false;
      throw new Error("connection reset");
    }
    return original(key, expected, next);
  };

  await assert.rejects(
    () => h.run(revokeEvent("order_refunded", "o-2", true)),
    /connection reset/,
  );
  assert.equal(h.events.has("o-2:order_refunded"), false, "o evento não pode ser gravado antes das linhas");

  // Reentrega: a linha do pedido já está revogada; a secundária agora grava.
  await h.run(revokeEvent("order_refunded", "o-2", true));
  assert.equal(row(h.subs)?.status, "refunded");
  assert.equal(h.subs.get("o-2")?.status, "refunded");
  assert.equal(h.events.has("o-2:order_refunded"), true);
});

test("aprovação sempre consulta a venda, mesmo com sck e e-mail no payload", async () => {
  const calls: string[] = [];
  const h = harness({
    sales: async (orderId) => {
      calls.push(orderId);
      return { status: "paid", sck: null, email: null };
    },
  });
  await h.run(subEvent("order_approved", "o-1", U_NEW, { sck: USER, email: "ana@example.com" }));

  assert.deepEqual(calls, ["o-1"]);
  assert.equal(row(h.subs)?.status, "active");
});

test("renovação consultada como refunded ou chargedback não concede, mesmo com dados completos", async () => {
  for (const status of ["refunded", "chargedback"]) {
    const h = harness({ sales: async () => ({ status, sck: null, email: null }) });
    await h.run(subEvent("subscription_renewed", "o-1", U_NEW, { sck: USER, email: "ana@example.com" }));
    assert.equal(h.subs.size, 0, `concedeu com venda ${status}`);
    assert.equal(h.events.size, 1, "o evento é gravado mesmo assim");
  }
});

test("controle da consulta: venda paga com dados completos concede", async () => {
  const h = harness({ sales: async () => ({ status: "paid", sck: null, email: null }) });
  await h.run(subEvent("subscription_renewed", "o-1", U_NEW, { sck: USER, email: "ana@example.com" }));
  assert.equal(row(h.subs)?.status, "active");
  assert.equal(row(h.subs)?.access_until, U_NEW);
});

test("falha da consulta não bloqueia a concessão", async () => {
  const h = harness({ sales: async () => null });
  await h.run(subEvent("subscription_renewed", "o-1", U_NEW, { email: "ana@example.com" }));
  assert.equal(row(h.subs)?.status, "active");
});

test("controle da consulta: cancelamento com dados completos não consulta a venda", async () => {
  const calls: string[] = [];
  const h = harness({
    sales: async (orderId) => {
      calls.push(orderId);
      return null;
    },
  });
  await h.run(subEvent("subscription_canceled", "o-1", U_NEW, { sck: USER, email: "ana@example.com" }));
  assert.deepEqual(calls, []);
});

// ---------------------------------------------------------------------------
// F1 (revisão de segurança): aprovação que não pode conceder não é dedupada.
// ---------------------------------------------------------------------------

test("F1: plano não resolvido falha sem gravar; a reentrega com a configuração certa concede", async () => {
  const body = subEvent("order_approved", "o-1", U_NEW);
  const h = harness({ planIds: {} });
  await assert.rejects(
    () => h.run(body),
    (error) =>
      error instanceof GrantGapError &&
      error.gap === "plan_unresolved" &&
      error.message === "order_approved: plan_unresolved",
  );
  assert.equal(h.events.size, 0);
  assert.equal(h.subs.size, 0);

  // Mesmo evento, depois de corrigir KIWIFY_PLAN_ID_*: não pode ficar dedupado.
  const outcome = await processKiwifyEvent({ ...h.deps, planIds: PLAN_IDS }, eventOf(body));
  assert.equal(outcome, "processed");
  assert.equal(row(h.subs)?.status, "active");
  assert.equal(row(h.subs)?.access_until, U_NEW);
  assert.equal(h.events.size, 1);
});

test("F1: aprovação sem data de acesso falha sem gravar", async () => {
  const h = harness();
  await assert.rejects(
    () => h.run(subEvent("order_approved", "o-1", null)),
    (error) => error instanceof GrantGapError && error.gap === "no_access_date",
  );
  assert.equal(h.events.size, 0);
  assert.equal(h.subs.size, 0);
});

// Captura o console.error de um caso; devolve a linha registrada.
function captureLog(t: { mock: { method: (object: object, key: string, impl: (...args: unknown[]) => void) => unknown } }) {
  const logged: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  });
  return logged;
}

test("F1/N2: sem Subscription é ignorado, sem gravar, e loga tipo, motivo e prefixo do pedido", async (t) => {
  const logged = captureLog(t);
  const h = harness();
  const outcome = await h.run({
    order_id: "9b1c2d3e-0000-4000-8000-000000000001",
    order_status: "paid",
    webhook_event_type: "order_approved",
    Customer: { email: "ana@example.com" },
  });
  assert.equal(outcome, "ignored");
  assert.equal(h.events.size, 0);
  assert.equal(h.subs.size, 0);
  assert.equal(logged.length, 1);
  // UUID inteiro é apagado pelo sanitizador: sai só o prefixo de 8 caracteres.
  assert.match(logged[0], /order_approved: no_subscription order=9b1c2d3e/);
  assert.doesNotMatch(logged[0], /000000000001/, "o UUID inteiro não pode sair no log");
  assert.doesNotMatch(logged[0], /ana@example\.com|example\.com/, "o log não pode ter e-mail");
});

test("N2 controle: id curto e seguro vai inteiro no log", async (t) => {
  const logged = captureLog(t);
  const h = harness();
  await h.run({
    order_id: "pedido-abc123",
    order_status: "paid",
    webhook_event_type: "order_approved",
  });
  assert.equal(logged.length, 1);
  assert.match(logged[0], /order=pedido-abc123\b/);
});

test("N2 hostil: id com e-mail não aparece no log, nem em parte", async (t) => {
  const logged = captureLog(t);
  const h = harness();
  await h.run({
    order_id: "ana@example.com",
    order_status: "paid",
    webhook_event_type: "order_approved",
  });
  assert.equal(logged.length, 1);
  assert.match(logged[0], /order=\[redacted\]/);
  assert.doesNotMatch(logged[0], /ana|example/);
});

test("controle F1: o mesmo pedido com Subscription e plano válido concede e grava", async () => {
  const h = harness();
  const outcome = await h.run(subEvent("order_approved", "o-1", U_NEW));
  assert.equal(outcome, "processed");
  assert.equal(row(h.subs)?.status, "active");
  assert.equal(h.events.size, 1);
});

test("controle F1: pedido já estornado com plano não resolvido é ignorado como antes, sem falhar", async () => {
  const h = harness({ planIds: {} });
  await h.run(revokeEvent("order_refunded", "o-1"));
  const outcome = await h.run(subEvent("order_approved", "o-1", U_NEW));
  assert.equal(outcome, "processed");
  assert.equal(row(h.subs)?.status, "refunded");
  assert.equal(h.events.size, 2);
});

test("controle F1: venda consultada como estornada com plano não resolvido não falha", async () => {
  const h = harness({
    planIds: {},
    sales: async () => ({ status: "refunded", sck: null, email: null }),
  });
  const outcome = await h.run(subEvent("subscription_renewed", "o-1", U_NEW));
  assert.equal(outcome, "processed");
  assert.equal(h.subs.size, 0);
  assert.equal(h.events.size, 1);
});
