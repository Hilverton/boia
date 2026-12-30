import assert from "node:assert/strict";
import test from "node:test";

import {
  buildEmailRedirectTo,
  loginNotice,
  parseConfirmParams,
  siteOrigin,
} from "./auth-confirm.ts";

const params = (query: string) => new URLSearchParams(query);

test("parseConfirmParams: code válido vira troca de código", () => {
  assert.deepEqual(parseConfirmParams(params("code=abc-123_DEF.x~y")), {
    kind: "code",
    code: "abc-123_DEF.x~y",
  });
});

test("parseConfirmParams: token_hash + type aceitos para signup, email e email_change", () => {
  for (const type of ["signup", "email", "email_change"]) {
    assert.deepEqual(parseConfirmParams(params(`token_hash=h0a1f&type=${type}`)), {
      kind: "otp",
      tokenHash: "h0a1f",
      type,
    });
  }
});

test("parseConfirmParams: type fora da lista (recovery, magiclink, inventado) é rejeitado", () => {
  for (const type of ["recovery", "magiclink", "invite", "phone_change", "", "SIGNUP"]) {
    assert.deepEqual(
      parseConfirmParams(params(`token_hash=h0a1f&type=${encodeURIComponent(type)}`)),
      { kind: "invalid" },
      `type=${type}`,
    );
  }
});

test("parseConfirmParams: token_hash sem type, type sem token_hash ou nada → inválido", () => {
  assert.deepEqual(parseConfirmParams(params("token_hash=h0a1f")), { kind: "invalid" });
  assert.deepEqual(parseConfirmParams(params("type=signup")), { kind: "invalid" });
  assert.deepEqual(parseConfirmParams(params("")), { kind: "invalid" });
});

test("parseConfirmParams: valores hostis (espaço, aspas, barra, vazio, longo demais) são rejeitados", () => {
  const hostile = [
    "code=",
    "code=a%20b",
    "code=%22%3E%3Cscript",
    "code=..%2F..%2Fadmin",
    "code=https%3A%2F%2Fevil.test",
    `code=${"a".repeat(257)}`,
    "token_hash=%27%20or%201%3D1&type=signup",
    `token_hash=${"a".repeat(257)}&type=signup`,
  ];
  for (const query of hostile) {
    assert.deepEqual(parseConfirmParams(params(query)), { kind: "invalid" }, query);
  }
});

test("parseConfirmParams: code inválido não cai para token_hash (decisão determinística)", () => {
  assert.deepEqual(parseConfirmParams(params("code=a%20b&token_hash=h0a1f&type=signup")), {
    kind: "invalid",
  });
});

test("parseConfirmParams: não existe parâmetro next/redirect que altere o destino", () => {
  // O resultado só carrega código ou token e tipo; nenhum campo de destino.
  const result = parseConfirmParams(params("code=abc&next=https%3A%2F%2Fevil.test"));
  assert.deepEqual(result, { kind: "code", code: "abc" });
  assert.ok(!("next" in result));
});

// F3: a origem do e-mail de confirmação vem de SITE_URL (ou de localhost fora de produção).
// O Host e X-Forwarded-* controlados pelo cliente nunca viram origem.

const PROD = { isProduction: true } as const;
const DEV = { isProduction: false } as const;

test("F3 controle: SITE_URL https vira o emailRedirectTo, mesmo com Host hostil", () => {
  assert.equal(
    buildEmailRedirectTo({ ...PROD, siteUrl: "https://app.test", host: "evil.test" }),
    "https://app.test/auth/confirm",
  );
  assert.equal(
    buildEmailRedirectTo({ ...DEV, siteUrl: "https://app.test", host: "localhost:3000" }),
    "https://app.test/auth/confirm",
    "SITE_URL vale também fora de produção",
  );
});

test("F3: SITE_URL com caminho, busca ou porta padrão vira só a origem", () => {
  assert.equal(siteOrigin("https://app.test/algum/caminho?x=1#y"), "https://app.test");
  assert.equal(siteOrigin("https://app.test:8443"), "https://app.test:8443");
  assert.equal(siteOrigin("https://app test"), null, "espaço no meio do host não é URL válida");
});

test("F3: SITE_URL http só serve para localhost e 127.0.0.1", () => {
  assert.equal(siteOrigin("http://localhost:3000"), "http://localhost:3000");
  assert.equal(siteOrigin("http://127.0.0.1:3000"), "http://127.0.0.1:3000");
  assert.equal(siteOrigin("http://app.test"), null);
  assert.equal(siteOrigin("http://app.test.localhost.evil.test"), null);
});

test("F3: SITE_URL hostil ou inválida vira null, sem cair para o Host", () => {
  const hostile = [
    "javascript:alert(1)",
    "ftp://app.test",
    "not a url",
    "https://",
    "https://evil.test@app.test",
    "https://user:pass@app.test",
    "//app.test",
    "app.test",
  ];
  for (const siteUrl of hostile) {
    assert.equal(siteOrigin(siteUrl), null, siteUrl);
    assert.equal(buildEmailRedirectTo({ ...DEV, siteUrl, host: "localhost:3000" }), undefined, siteUrl);
    assert.equal(buildEmailRedirectTo({ ...PROD, siteUrl, host: "app.test" }), undefined, siteUrl);
  }
});

test("F3: produção sem SITE_URL não usa o Host (nem com valor de cabeçalho confiável)", () => {
  assert.equal(buildEmailRedirectTo({ ...PROD, siteUrl: undefined, host: "app.test" }), undefined);
  assert.equal(buildEmailRedirectTo({ ...PROD, siteUrl: "", host: "app.test" }), undefined);
  assert.equal(buildEmailRedirectTo({ ...PROD, siteUrl: "   ", host: "localhost:3000" }), undefined);
});

test("F3 controle: fora de produção sem SITE_URL, Host localhost/127.0.0.1 vale em http", () => {
  assert.equal(
    buildEmailRedirectTo({ ...DEV, siteUrl: undefined, host: "localhost:3000" }),
    "http://localhost:3000/auth/confirm",
  );
  assert.equal(
    buildEmailRedirectTo({ ...DEV, siteUrl: "", host: "127.0.0.1:3000" }),
    "http://127.0.0.1:3000/auth/confirm",
  );
});

test("F3: fora de produção sem SITE_URL, Host que não é localhost é omitido", () => {
  const hostile = [
    "evil.test",
    "app.test:3000",
    "localhost@evil.test",
    "localhost/evil",
    "localhost.evil.test",
    "localhost:99999",
    "[::1]:3000",
    "",
    null,
  ];
  for (const host of hostile) {
    assert.equal(buildEmailRedirectTo({ ...DEV, siteUrl: undefined, host }), undefined, String(host));
  }
});

test("loginNotice: só o código conhecido passa; listas, URLs e outros valores viram null", () => {
  assert.equal(loginNotice("confirm-failed"), "confirm-failed");
  assert.equal(loginNotice("https://evil.test"), null);
  assert.equal(loginNotice(["confirm-failed"]), null);
  assert.equal(loginNotice(undefined), null);
  assert.equal(loginNotice(""), null);
});
