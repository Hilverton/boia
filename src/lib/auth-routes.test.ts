import assert from "node:assert/strict";
import test from "node:test";

import { redirectFor } from "./auth-routes.ts";

test("redirectFor: visitante é mandado para /login fora das rotas públicas", () => {
  assert.equal(redirectFor("/", false), "/login");
  assert.equal(redirectFor("/projetos", false), "/login");
  assert.equal(redirectFor("/projetos/abc", false), "/login");
});

test("redirectFor: /auth/confirm não redireciona para login, com ou sem sessão", () => {
  assert.equal(redirectFor("/auth/confirm", false), null);
  assert.equal(redirectFor("/auth/confirm", true), null);
  assert.equal(redirectFor("/auth", false), null);
});

test("redirectFor: prefixo parecido não conta como /auth (/authorize continua protegido)", () => {
  assert.equal(redirectFor("/authorize", false), "/login");
  assert.equal(redirectFor("/auth-admin/x", false), "/login");
});

test("redirectFor: login e cadastro ficam abertos para visitante", () => {
  assert.equal(redirectFor("/login", false), null);
  assert.equal(redirectFor("/signup", false), null);
});

test("redirectFor: quem já entrou sai de /login e /signup para /", () => {
  assert.equal(redirectFor("/login", true), "/");
  assert.equal(redirectFor("/signup", true), "/");
  assert.equal(redirectFor("/", true), null);
  assert.equal(redirectFor("/galeria", true), null);
});
