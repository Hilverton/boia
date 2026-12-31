import assert from "node:assert/strict";
import test from "node:test";

import { NextRequest } from "next/server.js";

import { stubModules } from "../../../lib/testing/module-stubs.ts";

const state = globalThis as typeof globalThis & {
  testSession?: { id: string } | null;
  testGetUserError?: { status: number } | null;
  testCalls?: unknown[];
};

stubModules({
  "@/lib/supabase/server": `
    export async function createClient() {
      return { auth: {
        getUser: async () => ({
          data: { user: globalThis.testGetUserError ? null : globalThis.testSession },
          error: globalThis.testGetUserError ?? null,
        }),
        verifyOtp: async (args) => { globalThis.testCalls.push(["verifyOtp", args]); return { error: null }; },
        exchangeCodeForSession: async (code) => { globalThis.testCalls.push(["code", code]); return { error: null }; },
      } };
    }
  `,
});

const { GET, POST } = await import("./route.ts");

const ORIGIN = "https://app.test";
const FAILED = `${ORIGIN}/app/login?notice=confirm-failed`;
const FORM = { token_hash: "h0a1f", type: "signup" };
const VERIFIED = [["verifyOtp", { token_hash: "h0a1f", type: "signup" }]];

function reset(session: { id: string } | null = null, getUserError: { status: number } | null = null) {
  state.testSession = session;
  state.testGetUserError = getUserError;
  state.testCalls = [];
}

async function get(query: string) {
  const response = await GET(new NextRequest(`${ORIGIN}/auth/confirm?${query}`));
  return { location: response.headers.get("location"), calls: state.testCalls };
}

async function post(fields: Record<string, string>, origin: string | null = ORIGIN) {
  const headers: Record<string, string> = {
    host: "app.test",
    "content-type": "application/x-www-form-urlencoded",
  };
  if (origin !== null) headers.origin = origin;
  const response = await POST(
    new NextRequest(`${ORIGIN}/auth/confirm`, {
      method: "POST",
      headers,
      body: new URLSearchParams(fields).toString(),
    }),
  );
  return {
    status: response.status,
    location: response.headers.get("location"),
    calls: state.testCalls,
  };
}

test("GET com token_hash não cria sessão: vai para a página de confirmação", async () => {
  for (const session of [null, { id: "victim" }]) {
    reset(session);
    assert.deepEqual(await get("token_hash=h0a1f&type=signup"), {
      location: `${ORIGIN}/auth/confirm/review?token_hash=h0a1f&type=signup`,
      calls: [],
    });
  }
});

test("GET com code continua trocando o código por sessão", async () => {
  reset();
  assert.deepEqual(await get("code=abc"), { location: `${ORIGIN}/app`, calls: [["code", "abc"]] });
});

test("POST de mesma origem, sem sessão, chama verifyOtp e redireciona com 303", async () => {
  reset();
  assert.deepEqual(await post(FORM), { status: 303, location: `${ORIGIN}/app`, calls: VERIFIED });
});

test("POST de outra origem ou sem Origin é recusado antes de verifyOtp", async () => {
  for (const origin of [null, "null", "https://evil.test", "https://sibling.app.test"]) {
    reset();
    const result = await post(FORM, origin);
    assert.deepEqual([result.status, result.calls], [403, []], String(origin));
  }
});

test("POST com sessão aberta não a substitui sem o consentimento dessa mesma conta", async () => {
  // Sem consentimento, ou consentimento dado para outra conta (página velha): volta a perguntar.
  for (const extra of [{}, { replace: "someone-else" }] as Record<string, string>[]) {
    reset({ id: "victim" });
    assert.deepEqual(await post({ ...FORM, ...extra }), {
      status: 303,
      location: `${ORIGIN}/auth/confirm/review?token_hash=h0a1f&type=signup`,
      calls: [],
    });
  }
  reset({ id: "victim" });
  assert.deepEqual(await post({ ...FORM, replace: "victim" }), {
    status: 303,
    location: `${ORIGIN}/app`,
    calls: VERIFIED,
  });
});

test("POST: falha do serviço ao ler a sessão não gasta o token", async () => {
  reset({ id: "victim" }, { status: 503 });
  assert.deepEqual(await post(FORM), { status: 303, location: FAILED, calls: [] });
});

test("POST: campos inválidos ou `code` no formulário não verificam nada", async () => {
  for (const fields of [{}, { code: "abc" }, { token_hash: "h0a1f", type: "recovery" }]) {
    reset();
    assert.deepEqual(await post(fields as Record<string, string>), {
      status: 303,
      location: FAILED,
      calls: [],
    });
  }
});
