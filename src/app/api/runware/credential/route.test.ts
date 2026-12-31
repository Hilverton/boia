import assert from "node:assert/strict";
import test from "node:test";

import { NEXT_HEADERS_STUB, stubModules } from "../../../../lib/testing/module-stubs.ts";

const state = globalThis as typeof globalThis & { testEffects?: string[] };

// Registra, em ordem, tudo que sairia do processo: chamada à Runware e escritas no banco.
const ADMIN_STUB = `
export function createAdminClient() {
  const done = (effect) => {
    const query = { eq: () => query, then: (resolve) => {
      globalThis.testEffects.push(effect);
      resolve({ error: null });
    } };
    return query;
  };
  return {
    rpc: async (name) => { globalThis.testEffects.push(name); return { error: null }; },
    from: () => ({ update: () => done("update"), delete: () => done("delete") }),
  };
}
`;

stubModules({
  "next/headers": NEXT_HEADERS_STUB,
  "@/lib/supabase/admin": ADMIN_STUB,
  "@/lib/dal": `export async function requireUser() { return { userId: "u1" }; }`,
  "@/lib/runware/client": `
    export class RunwareApiError extends Error {}
    export async function runwareFetch() {
      globalThis.testEffects.push("runware");
      return [{ balance: 1 }];
    }
  `,
});

const { POST, DELETE } = await import("./route.ts");

const URL_ = "https://app.test/api/runware/credential";
const SAVED = ["runware", "save_runware_key", "update"];

async function post(headers: Record<string, string>) {
  state.testEffects = [];
  const request = new Request(URL_, {
    method: "POST",
    headers: { host: "app.test", ...headers },
    body: JSON.stringify({ key: "abcdefgh12345678" }),
  });
  const response = await POST(request);
  return { status: response.status, effects: state.testEffects };
}

async function remove(headers: Record<string, string>) {
  state.testEffects = [];
  const request = new Request(URL_, { method: "DELETE", headers: { host: "app.test", ...headers } });
  const response = await DELETE(request);
  return { status: response.status, effects: state.testEffects };
}

test("POST credential: o cliente do app (JSON, mesma origem) continua salvando", async () => {
  const cases: Record<string, string>[] = [
    { "content-type": "application/json", origin: "https://app.test" },
    { "content-type": "Application/JSON; charset=utf-8", origin: "https://app.test" },
    // Cliente que não é navegador não manda Origin.
    { "content-type": "application/json" },
  ];
  for (const headers of cases) {
    assert.deepEqual(await post(headers), { status: 200, effects: SAVED }, JSON.stringify(headers));
  }
});

test("POST credential: Content-Type que não é application/json é recusado sem efeito", async () => {
  for (const type of [
    "text/plain",
    "text/plain;charset=UTF-8",
    "text/plain; application/json",
    "application/jsonx",
    "application/x-www-form-urlencoded",
    "",
  ]) {
    assert.deepEqual(
      await post({ "content-type": type, origin: "https://app.test" }),
      { status: 415, effects: [] },
      type,
    );
  }
});

const FOREIGN_ORIGINS = [
  "https://evil.test",
  "https://sibling.app.test",
  "https://app.test.evil.test",
  "https://app.test:8443",
  "https://app.test@evil.test",
  "https://evil.test/https://app.test",
  "https://app.test, https://evil.test",
  "null",
  "app.test",
  "",
];

test("POST e DELETE credential: Origin de outro host é recusado sem efeito", async () => {
  for (const origin of FOREIGN_ORIGINS) {
    assert.deepEqual(
      await post({ "content-type": "application/json", origin }),
      { status: 403, effects: [] },
      `POST ${origin}`,
    );
    assert.deepEqual(await remove({ origin }), { status: 403, effects: [] }, `DELETE ${origin}`);
  }
});

test("DELETE credential: o cliente do app (sem corpo, mesma origem) continua removendo", async () => {
  assert.deepEqual(await remove({ origin: "https://app.test" }), {
    status: 200,
    effects: ["delete"],
  });
});
