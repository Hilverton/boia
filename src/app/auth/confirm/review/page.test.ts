import assert from "node:assert/strict";
import test from "node:test";

import { createElement } from "react";
import { prerender } from "react-dom/static";
import ts from "typescript";

import { NEXT_HEADERS_STUB, stubModules } from "../../../../lib/testing/module-stubs.ts";

const state = globalThis as typeof globalThis & {
  testSession?: { id: string; email: string } | null;
};

stubModules(
  {
    "next/headers": NEXT_HEADERS_STUB,
    "next/link": `export default "a";`,
    "next/navigation": "export function redirect(path) { throw new Error('redirect ' + path); }",
    "@/lib/supabase/server": `
      export async function createClient() {
        return { auth: { getUser: async () => ({ data: { user: globalThis.testSession } }) } };
      }
    `,
  },
  (source) =>
    ts.transpileModule(source, {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext },
    }).outputText,
);

// Especificador em variável: o `tsc` não precisa resolver o .tsx a partir de um teste.
const pagePath = "./page.tsx";
const { default: Page } = (await import(pagePath)) as typeof import("./page");

async function render(query: Record<string, string>) {
  const errors: string[] = [];
  const { prelude } = await prerender(
    createElement(Page, { searchParams: Promise.resolve(query) }),
    { onError: (error) => void errors.push((error as Error).message) },
  );
  return { html: await new Response(prelude).text(), errors };
}

test("sem sessão: formulário POST para /auth/confirm com o token, sem aviso de troca", async () => {
  state.testSession = null;
  const { html, errors } = await render({ token_hash: "h0a1f", type: "signup" });
  assert.deepEqual(errors, []);
  const form = /<form [^>]*>/.exec(html)?.[0] ?? "";
  assert.match(form, / method="post"/);
  assert.match(form, / action="\/auth\/confirm"/);
  assert.match(html, /name="token_hash" value="h0a1f"/);
  assert.match(html, /name="type" value="signup"/);
  assert.match(html, /<button type="submit"/);
  assert.doesNotMatch(html, /name="replace"/);
});

test("com sessão: mostra a conta atual e exige marcar o consentimento dela", async () => {
  state.testSession = { id: "victim-id", email: "vitima@example.com" };
  const { html, errors } = await render({ token_hash: "h0a1f", type: "signup" });
  assert.deepEqual(errors, []);
  assert.match(html, /vitima@example\.com/);
  const checkbox = /<input type="checkbox"[^>]*>/.exec(html)?.[0] ?? "";
  for (const attribute of [/ name="replace"/, / required=""/, / value="victim-id"/]) {
    assert.match(checkbox, attribute);
  }
});

test("parâmetros inválidos não mostram formulário: vão para o login", async () => {
  state.testSession = null;
  const { html, errors } = await render({ token_hash: "h0a1f", type: "recovery" });
  assert.deepEqual(errors, ["redirect /app/login?notice=confirm-failed"]);
  assert.doesNotMatch(html, /<form/);
});
