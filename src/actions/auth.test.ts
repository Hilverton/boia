import assert from "node:assert/strict";
import test from "node:test";

import { NEXT_HEADERS_STUB, stubModules } from "../lib/testing/module-stubs.ts";

const state = globalThis as typeof globalThis & {
  testHeaders?: Headers;
  testSupabaseCalls?: string[];
  testUpdates?: unknown[];
};

stubModules({
  "next/headers": NEXT_HEADERS_STUB,
  "next/cache": "export function revalidatePath() {}",
  "next/navigation": "export function redirect(path) { throw new Error('redirect ' + path); }",
  "@/lib/supabase/server": `
    export async function createClient() {
      const call = async (name, email) => {
        globalThis.testSupabaseCalls.push(name + " " + email);
        const ok = email === "ana@example.com";
        return { data: { session: null }, error: ok ? null : { status: 400, code: "invalid_credentials" } };
      };
      return { auth: {
        signInWithPassword: ({ email }) => call("login", email),
        signUp: ({ email }) => call("signup", email),
        getUser: async () => ({ data: { user: { id: "u1", email: "ana@example.com" } } }),
        updateUser: async (attrs) => { globalThis.testUpdates.push(attrs); return { error: null }; },
      }, from: () => ({ update: () => ({ eq: async () => ({ error: null }) }) }) };
    }
  `,
});

const { login, signup, updateProfile } = await import("./auth.ts");

const RATE_LIMITED = "Muitas tentativas. Aguarde alguns minutos e tente de novo.";

async function attempt(action: typeof login, ip: string, email: string) {
  state.testHeaders = new Headers({ "x-forwarded-for": ip });
  state.testSupabaseCalls = [];
  const form = new FormData();
  form.set("name", "Ana");
  form.set("email", email);
  form.set("password", "Senha-123!");
  const result = await action({}, form);
  return { limited: result.error === RATE_LIMITED, calls: state.testSupabaseCalls.length };
}

/** Repete até ser barrado; devolve quantas tentativas chegaram ao Supabase. */
async function allowed(action: typeof login, next: (i: number) => [ip: string, email: string]) {
  for (let i = 0; i < 100; i += 1) {
    const result = await attempt(action, ...next(i));
    if (result.limited) {
      assert.equal(result.calls, 0, "tentativa barrada não pode chegar ao Supabase");
      return i;
    }
    assert.equal(result.calls, 1);
  }
  return Infinity;
}

test("login: limite por IP, mesmo trocando de e-mail; outro IP segue livre", async () => {
  assert.equal(await allowed(login, (i) => ["203.0.113.1", `a${i}@example.com`]), 30);
  assert.deepEqual(await attempt(login, "203.0.113.2", "fresh@example.com"), {
    limited: false,
    calls: 1,
  });
});

test("login: o mesmo IP e e-mail param em 10, sem travar o dono em outro IP", async () => {
  assert.equal(await allowed(login, () => ["203.0.113.50", "alvo@example.com"]), 10);
  assert.deepEqual(await attempt(login, "203.0.113.51", "alvo@example.com"), { limited: false, calls: 1 });
});

test("login: limite por e-mail, mesmo trocando de IP e de caixa", async () => {
  const count = await allowed(login, (i) => [
    `198.51.100.${i + 1}`,
    i % 2 ? "Vitima@Example.com" : "vitima@example.com",
  ]);
  assert.equal(count, 50);
});

test("signup: limite por IP", async () => {
  assert.equal(await allowed(signup, (i) => ["203.0.113.50", `s${i}@example.com`]), 5);
});

test("signup: limite por e-mail", async () => {
  assert.equal(await allowed(signup, (i) => [`192.0.2.${i + 1}`, "same@example.com"]), 5);
});

test("updateProfile: troca de senha envia current_password; só o nome não envia", async () => {
  for (const [newPassword, expected] of [["Nova-Senha-123!", "Senha-123!"], ["", undefined]] as const) {
    state.testSupabaseCalls = [];
    state.testUpdates = [];
    const form = new FormData();
    form.set("name", "Ana");
    form.set("email", "ana@example.com");
    form.set("currentPassword", "Senha-123!");
    form.set("newPassword", newPassword);
    form.set("confirmPassword", newPassword);
    await updateProfile({}, form);
    assert.equal(state.testUpdates.length, 1);
    assert.equal((state.testUpdates[0] as { current_password?: string }).current_password, expected);
  }
});
