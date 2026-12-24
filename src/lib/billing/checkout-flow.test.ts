import assert from "node:assert/strict";
import test from "node:test";

import type Stripe from "stripe";

import type { CheckoutPort, CheckoutRequest, CustomerRef } from "./checkout-flow.ts";
import { startCheckout } from "./checkout-flow.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER_USER = "22222222-2222-4222-8222-222222222222";
const ORIGIN = "https://boia.exemplo.test";
const NEW_CUSTOMER = "cus_novo";

type FakeInit = {
  /** Clientes que a busca por e-mail devolve. */
  byEmail: CustomerRef[];
  /** Clientes com assinatura viva. */
  live: string[];
  /** Sessões abertas, por cliente. */
  open: Record<string, string[]>;
  /** Nomes de métodos da porta que falham com erro. */
  failures: string[];
  /** Sessão criada sem URL. */
  sessionWithoutUrl: boolean;
};

/**
 * Porta falsa com estado: sessões abertas saem da lista ao expirar, e o cliente criado passa a
 * aparecer na busca por e-mail (como no Stripe). `calls` guarda a ordem das chamadas.
 */
function fakePort(init: Partial<FakeInit> = {}) {
  const state: FakeInit = {
    byEmail: [],
    live: [],
    open: {},
    failures: [],
    sessionWithoutUrl: false,
    ...init,
  };
  const calls: string[] = [];
  const created: Array<{ id: string; params: Stripe.Checkout.SessionCreateParams }> = [];
  const customerCreates: Array<{ email: string | null; userId: string; idempotencyKey: string }> = [];
  const expired: string[] = [];
  let sessionSeq = 0;

  const fail = (method: string) => {
    if (state.failures.includes(method)) throw new Error(`stripe: ${method} failed`);
  };

  const port: CheckoutPort = {
    async listCustomersByEmail(email) {
      calls.push(`listCustomersByEmail:${email}`);
      fail("listCustomersByEmail");
      return [...state.byEmail];
    },
    async createCustomer(input) {
      calls.push("createCustomer");
      fail("createCustomer");
      customerCreates.push(input);
      if (input.email !== null) state.byEmail.push({ id: NEW_CUSTOMER, metadataUserId: input.userId });
      return NEW_CUSTOMER;
    },
    async hasLiveSubscription(customerId) {
      calls.push(`live:${customerId}`);
      fail("hasLiveSubscription");
      return state.live.includes(customerId);
    },
    async createSession(params) {
      calls.push("createSession");
      fail("createSession");
      sessionSeq += 1;
      const id = `cs_${sessionSeq}`;
      created.push({ id, params });
      const customer = params.customer ?? "";
      state.open[customer] = [...(state.open[customer] ?? []), id];
      return { id, url: state.sessionWithoutUrl ? null : `https://checkout.test/${id}` };
    },
    async listOpenSessions(customerId) {
      calls.push(`listOpen:${customerId}`);
      fail("listOpenSessions");
      return [...(state.open[customerId] ?? [])];
    },
    async expireSession(sessionId) {
      calls.push(`expire:${sessionId}`);
      fail("expireSession");
      for (const [customer, ids] of Object.entries(state.open)) {
        state.open[customer] = ids.filter((id) => id !== sessionId);
      }
      expired.push(sessionId);
    },
  };

  return { port, state, calls, created, customerCreates, expired };
}

function request(overrides: Partial<CheckoutRequest> = {}): CheckoutRequest {
  return {
    priceId: "price_essencial",
    userId: USER,
    email: "ana@exemplo.test",
    origin: ORIGIN,
    storedCustomerIds: [],
    ...overrides,
  };
}

test("sem cliente salvo nem no Stripe: cria o cliente com a chave por usuário e a sessão vai nele", async () => {
  const f = fakePort();

  const outcome = await startCheckout(f.port, request());

  assert.deepEqual(outcome, { kind: "url", url: "https://checkout.test/cs_1" });
  assert.deepEqual(f.customerCreates, [
    { email: "ana@exemplo.test", userId: USER, idempotencyKey: `billing-customer:${USER}` },
  ]);
  assert.equal(f.created[0]?.params.customer, NEW_CUSTOMER);
  assert.equal("customer_email" in (f.created[0]?.params ?? {}), false);
  assert.deepEqual(f.expired, []);
});

test("cliente existente pelo e-mail, com o mesmo user_id, é adotado: nenhum cliente novo", async () => {
  const f = fakePort({ byEmail: [{ id: "cus_mail", metadataUserId: USER }] });

  const outcome = await startCheckout(f.port, request());

  assert.equal(outcome.kind, "url");
  assert.deepEqual(f.customerCreates, []);
  assert.equal(f.created[0]?.params.customer, "cus_mail");
  assert.ok(f.calls.includes("live:cus_mail"));
});

test("cliente do e-mail com user_id de outro usuário ou sem user_id: não é adotado nem checado", async () => {
  const f = fakePort({
    byEmail: [
      { id: "cus_alheio", metadataUserId: OTHER_USER },
      { id: "cus_sem_metadata", metadataUserId: null },
    ],
  });

  await startCheckout(f.port, request());

  assert.equal(f.customerCreates.length, 1);
  assert.equal(f.created[0]?.params.customer, NEW_CUSTOMER);
  assert.equal(
    f.calls.some((call) => call.includes("cus_alheio") || call.includes("cus_sem_metadata")),
    false,
  );
});

test("assinatura viva no cliente salvo: já assinado, sem criar cliente nem sessão", async () => {
  const f = fakePort({ live: ["cus_salvo"] });

  const outcome = await startCheckout(f.port, request({ storedCustomerIds: ["cus_salvo"] }));

  assert.deepEqual(outcome, { kind: "already_subscribed" });
  assert.equal(f.calls.includes("createCustomer"), false);
  assert.equal(f.calls.includes("createSession"), false);
});

test("assinatura viva em cliente achado pelo e-mail bloqueia, mesmo com outro cliente salvo", async () => {
  // Todos os candidatos são checados: o salvo não está vivo, o do e-mail está (webhook atrasado).
  const f = fakePort({
    byEmail: [{ id: "cus_mail", metadataUserId: USER }],
    live: ["cus_mail"],
  });

  const outcome = await startCheckout(f.port, request({ storedCustomerIds: ["cus_salvo"] }));

  assert.deepEqual(outcome, { kind: "already_subscribed" });
  assert.ok(f.calls.includes("live:cus_salvo"));
  assert.ok(f.calls.includes("live:cus_mail"));
  assert.equal(f.created.length, 0);
});

test("cliente salvo é preferido ao achado pelo e-mail", async () => {
  const f = fakePort({ byEmail: [{ id: "cus_mail", metadataUserId: USER }] });

  await startCheckout(f.port, request({ storedCustomerIds: ["cus_salvo"] }));

  assert.equal(f.created[0]?.params.customer, "cus_salvo");
});

test("dois checkouts (duas abas): o segundo expira a sessão aberta anterior do mesmo cliente, não a sua", async () => {
  const f = fakePort({
    byEmail: [{ id: "cus_mail", metadataUserId: USER }],
    open: { cus_mail: ["cs_antiga"] },
  });

  const outcome = await startCheckout(f.port, request());

  assert.deepEqual(outcome, { kind: "url", url: "https://checkout.test/cs_1" });
  assert.deepEqual(f.expired, ["cs_antiga"]);
  assert.deepEqual(f.state.open.cus_mail, ["cs_1"]);
  // Ordem: a sessão nova existe antes de qualquer expiração.
  assert.ok(f.calls.indexOf("createSession") < f.calls.indexOf("expire:cs_antiga"));
});

test("duas sessões antigas do mesmo cliente expiram as duas; sessões de outro cliente não são tocadas", async () => {
  const f = fakePort({
    byEmail: [{ id: "cus_mail", metadataUserId: USER }],
    open: { cus_mail: ["cs_a", "cs_b"], cus_outro: ["cs_alheia"] },
  });

  await startCheckout(f.port, request());

  assert.deepEqual([...f.expired].sort(), ["cs_a", "cs_b"]);
  assert.deepEqual(f.state.open.cus_outro, ["cs_alheia"]);
  assert.equal(f.calls.includes("expire:cs_alheia"), false);
});

test("falha ao listar as sessões abertas: erro, nenhuma URL, e a sessão nova é expirada", async () => {
  const f = fakePort({
    byEmail: [{ id: "cus_mail", metadataUserId: USER }],
    failures: ["listOpenSessions"],
  });

  await assert.rejects(startCheckout(f.port, request()), /listOpenSessions failed/);

  assert.deepEqual(f.expired, ["cs_1"]);
});

test("falha ao expirar uma sessão antiga: erro, e a tentativa de expirar a sessão nova acontece", async () => {
  const f = fakePort({
    byEmail: [{ id: "cus_mail", metadataUserId: USER }],
    open: { cus_mail: ["cs_antiga"] },
    failures: ["expireSession"],
  });

  await assert.rejects(startCheckout(f.port, request()), /could not expire another open session/);

  assert.ok(f.calls.includes("expire:cs_1"));
  assert.deepEqual(f.expired, []);
});

test("falha ao listar clientes pelo e-mail: erro antes de criar cliente ou sessão", async () => {
  const f = fakePort({ failures: ["listCustomersByEmail"] });

  await assert.rejects(startCheckout(f.port, request()), /listCustomersByEmail failed/);

  assert.equal(f.calls.includes("createCustomer"), false);
  assert.equal(f.calls.includes("createSession"), false);
});

test("falha na checagem de assinatura viva: erro, e nada é liberado nem criado", async () => {
  const f = fakePort({ byEmail: [{ id: "cus_mail", metadataUserId: USER }], failures: ["hasLiveSubscription"] });

  await assert.rejects(startCheckout(f.port, request()), /hasLiveSubscription failed/);

  assert.equal(f.calls.includes("createCustomer"), false);
  assert.equal(f.calls.includes("createSession"), false);
});

test("sem e-mail: não busca por e-mail e cria o cliente sem e-mail, com a mesma chave", async () => {
  const f = fakePort();

  await startCheckout(f.port, request({ email: null }));

  assert.equal(f.calls.some((call) => call.startsWith("listCustomersByEmail")), false);
  assert.deepEqual(f.customerCreates, [
    { email: null, userId: USER, idempotencyKey: `billing-customer:${USER}` },
  ]);
});

test("sessão sem URL: erro, a sessão nova é expirada e as antigas ficam como estavam", async () => {
  const f = fakePort({
    byEmail: [{ id: "cus_mail", metadataUserId: USER }],
    open: { cus_mail: ["cs_antiga"] },
    sessionWithoutUrl: true,
  });

  await assert.rejects(startCheckout(f.port, request()), /session without url/);

  assert.deepEqual(f.expired, ["cs_1"]);
  assert.equal(f.calls.includes("expire:cs_antiga"), false);
});
