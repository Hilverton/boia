import assert from "node:assert/strict";
import test from "node:test";

import { createKiwifySales, KIWIFY_API_BASE } from "./sales.ts";

type Call = { url: string; init: RequestInit };

const TOKEN_URL = `${KIWIFY_API_BASE}/oauth/token`;
const SALE_ID = "9b1c2d3e-0000-4000-8000-000000000002";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const TOKEN_OK = { access_token: "tok-1", token_type: "Bearer", expires_in: "86400" };
const SALE_OK = {
  id: SALE_ID,
  status: "paid",
  tracking: { sck: " 11111111-2222-4333-8444-555555555555 " },
  customer: { email: "Ana@Example.com", cpf: "00000000000" },
};

/** fetch falso: responde por URL e registra cada chamada. */
function fakeFetch(
  respond: (call: Call, index: number) => Response | Promise<Response>,
) {
  const calls: Call[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const call: Call = { url: String(input), init: init ?? {} };
    calls.push(call);
    return respond(call, calls.length);
  }) as typeof fetch;
  return { fetchFn, calls };
}

const tokenCalls = (calls: Call[]) => calls.filter((c) => c.url === TOKEN_URL);
const saleCalls = (calls: Call[]) => calls.filter((c) => c.url !== TOKEN_URL);

function build(fetchFn: typeof fetch, now: () => number = () => 0) {
  return createKiwifySales({
    clientId: "client-id-teste",
    clientSecret: "client-secret-teste",
    accountId: "account-teste",
    fetch: fetchFn,
    now,
  });
}

test("sales: pede o token por form-urlencoded e consulta a venda com os headers", async () => {
  const { fetchFn, calls } = fakeFetch((call) =>
    call.url === TOKEN_URL ? json(200, TOKEN_OK) : json(200, SALE_OK),
  );
  const { lookupSale } = build(fetchFn);

  const sale = await lookupSale(SALE_ID);

  const token = tokenCalls(calls)[0];
  assert.equal(token.init.method, "POST");
  assert.equal(
    (token.init.headers as Record<string, string>)["Content-Type"],
    "application/x-www-form-urlencoded",
  );
  const form = new URLSearchParams(String(token.init.body));
  assert.equal(form.get("client_id"), "client-id-teste");
  assert.equal(form.get("client_secret"), "client-secret-teste");

  const sales = saleCalls(calls);
  assert.equal(sales.length, 1);
  assert.equal(sales[0].url, `${KIWIFY_API_BASE}/sales/${SALE_ID}`);
  assert.equal(sales[0].init.method, "GET");
  const headers = sales[0].init.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer tok-1");
  assert.equal(headers["x-kiwify-account-id"], "account-teste");
  assert.ok(sales[0].init.signal, "a consulta precisa de timeout");

  assert.deepEqual(sale, {
    status: "paid",
    sck: "11111111-2222-4333-8444-555555555555",
    email: "ana@example.com",
  });
});

test("sales: o token fica em cache até perto do vencimento", async () => {
  let clock = 0;
  const { fetchFn, calls } = fakeFetch((call) =>
    call.url === TOKEN_URL ? json(200, TOKEN_OK) : json(200, SALE_OK),
  );
  const { lookupSale } = build(fetchFn, () => clock);

  await lookupSale(SALE_ID);
  await lookupSale(SALE_ID);
  assert.equal(tokenCalls(calls).length, 1, "o token devia ser reaproveitado");

  // expires_in = 86400 s; a margem de 60 s faz renovar antes do vencimento.
  clock = 86_400_000 - 60_000 + 1;
  await lookupSale(SALE_ID);
  assert.equal(tokenCalls(calls).length, 2, "o token devia ser renovado perto do vencimento");
});

test("sales: 429 devolve null e não repete a chamada", async () => {
  const { fetchFn, calls } = fakeFetch((call) =>
    call.url === TOKEN_URL ? json(200, TOKEN_OK) : new Response("", { status: 429 }),
  );
  const { lookupSale } = build(fetchFn);

  assert.equal(await lookupSale(SALE_ID), null);
  assert.equal(saleCalls(calls).length, 1, "não pode haver retry em 429");
});

test("sales: resposta da venda malformada é recusada por inteiro", async () => {
  const { fetchFn } = fakeFetch((call) =>
    call.url === TOKEN_URL ? json(200, TOKEN_OK) : json(200, { id: SALE_ID, customer: {} }),
  );
  const { lookupSale } = build(fetchFn);
  assert.equal(await lookupSale(SALE_ID), null);
});

test("sales: token malformado impede a consulta da venda", async () => {
  const { fetchFn, calls } = fakeFetch((call) =>
    call.url === TOKEN_URL ? json(200, { token_type: "Bearer" }) : json(200, SALE_OK),
  );
  const { lookupSale } = build(fetchFn);

  assert.equal(await lookupSale(SALE_ID), null);
  assert.equal(saleCalls(calls).length, 0);
});

test("sales: token recusado (400) descarta o cache e a próxima consulta pede outro", async () => {
  let saleAttempt = 0;
  const { fetchFn, calls } = fakeFetch((call) => {
    if (call.url === TOKEN_URL) return json(200, TOKEN_OK);
    saleAttempt += 1;
    return saleAttempt === 1
      ? json(400, { error: "auth_error", message: "Invalid token: access token is invalid" })
      : json(200, SALE_OK);
  });
  const { lookupSale } = build(fetchFn);

  assert.equal(await lookupSale(SALE_ID), null);
  assert.ok(await lookupSale(SALE_ID));
  assert.equal(tokenCalls(calls).length, 2, "o token recusado devia ser trocado");
});

test("sales: falha de rede e timeout devolvem null", async () => {
  const timeout = new DOMException("The operation was aborted due to timeout", "TimeoutError");
  const { fetchFn } = fakeFetch((call) => {
    if (call.url === TOKEN_URL) return json(200, TOKEN_OK);
    throw timeout;
  });
  const { lookupSale } = build(fetchFn);
  assert.equal(await lookupSale(SALE_ID), null);

  const offline = build(
    (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch,
  );
  assert.equal(await offline.lookupSale(SALE_ID), null);
});

test("sales: id da venda é codificado no caminho", async () => {
  const { fetchFn, calls } = fakeFetch((call) =>
    call.url === TOKEN_URL ? json(200, TOKEN_OK) : json(200, SALE_OK),
  );
  const { lookupSale } = build(fetchFn);
  await lookupSale("a/b?c");
  assert.equal(saleCalls(calls)[0].url, `${KIWIFY_API_BASE}/sales/a%2Fb%3Fc`);
});
