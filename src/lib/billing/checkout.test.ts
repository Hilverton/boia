import assert from "node:assert/strict";
import test from "node:test";

import { checkoutUrl } from "./checkout.ts";

const BUYER = { userId: "user-1", email: "a@exemplo.test", name: "Ana Souza" };
const ENV = {
  KIWIFY_CHECKOUT_URL_ESSENCIAL: "https://pay.kiwify.com.br/essencial-id",
  KIWIFY_CHECKOUT_URL_COMPLETO: "https://pay.kiwify.com.br/completo-id",
};

test("checkoutUrl: monta email, name e sck na URL do plano", () => {
  const url = new URL(checkoutUrl("essencial", BUYER, ENV) as string);
  assert.equal(url.origin + url.pathname, "https://pay.kiwify.com.br/essencial-id");
  assert.equal(url.searchParams.get("email"), "a@exemplo.test");
  assert.equal(url.searchParams.get("name"), "Ana Souza");
  assert.equal(url.searchParams.get("sck"), "user-1");
});

test("checkoutUrl: cada plano usa a sua variável, nunca a do outro", () => {
  assert.ok(checkoutUrl("completo", BUYER, ENV)?.startsWith("https://pay.kiwify.com.br/completo-id?"));
  assert.ok(checkoutUrl("essencial", BUYER, ENV)?.startsWith("https://pay.kiwify.com.br/essencial-id?"));
  assert.equal(
    checkoutUrl("completo", BUYER, { KIWIFY_CHECKOUT_URL_ESSENCIAL: ENV.KIWIFY_CHECKOUT_URL_ESSENCIAL }),
    null,
  );
});

test("checkoutUrl: variável ausente, vazia ou só com espaços devolve null", () => {
  for (const env of [{}, { KIWIFY_CHECKOUT_URL_ESSENCIAL: "" }, { KIWIFY_CHECKOUT_URL_ESSENCIAL: "   " }]) {
    assert.equal(checkoutUrl("essencial", BUYER, env), null, JSON.stringify(env));
  }
});

test("checkoutUrl: URL que não é https, inválida ou com esquema estranho devolve null", () => {
  const hostile = [
    "http://pay.kiwify.com.br/x",
    "javascript:alert(1)",
    "data:text/html,hi",
    "ftp://pay.kiwify.com.br/x",
    "pay.kiwify.com.br/x",
    "https://",
    "not a url",
  ];
  for (const raw of hostile) {
    assert.equal(
      checkoutUrl("essencial", BUYER, { KIWIFY_CHECKOUT_URL_ESSENCIAL: raw }),
      null,
      raw,
    );
  }
});

test("checkoutUrl: sem e-mail ou nome, só o sck entra; valores com caracteres especiais são codificados", () => {
  const bare = new URL(checkoutUrl("essencial", { userId: "u" }, ENV) as string);
  assert.equal(bare.searchParams.get("email"), null);
  assert.equal(bare.searchParams.get("name"), null);
  assert.equal(bare.searchParams.get("sck"), "u");

  const odd = checkoutUrl(
    "essencial",
    { userId: "u&x=1", email: "a+b@exemplo.test", name: " João & \"Maria\" #1 " },
    ENV,
  ) as string;
  const parsed = new URL(odd);
  assert.equal(parsed.searchParams.get("email"), "a+b@exemplo.test");
  assert.equal(parsed.searchParams.get("name"), "João & \"Maria\" #1");
  assert.equal(parsed.searchParams.get("sck"), "u&x=1");
  assert.equal(parsed.searchParams.get("x"), null);
});
