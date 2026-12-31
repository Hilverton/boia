import assert from "node:assert/strict";
import test from "node:test";

import { authPathWith, postLoginPath, redirectFor, validNextPath } from "./auth-routes.ts";

const UUID = "3f2b7c1e-8a4d-4e5f-9b6a-1c2d3e4f5a6b";
const PROJECT = `/app/projetos/${UUID}`;

test("redirectFor: a landing / é pública, com ou sem sessão, sem redirecionar", () => {
  assert.equal(redirectFor("/", false), null);
  assert.equal(redirectFor("/", true), null);
});

test("redirectFor: a landing vale só como raiz exata, nunca como prefixo", () => {
  assert.equal(redirectFor("/qualquer-coisa", false), "/app/login");
  assert.equal(redirectFor("/conheca", false), "/app/login");
  assert.equal(redirectFor("//", false), "/app/login");
});

test("redirectFor: a aplicação em /app exige sessão e manda visitante para /app/login", () => {
  assert.equal(redirectFor("/app", false), "/app/login");
  assert.equal(redirectFor("/app/galeria", false), "/app/login");
  assert.equal(redirectFor("/app/projetos/x", false), "/app/login");
  assert.equal(redirectFor("/app/billing", false), "/app/login");
});

test("redirectFor: a aplicação em /app fica aberta para quem entrou", () => {
  assert.equal(redirectFor("/app", true), null);
  assert.equal(redirectFor("/app/galeria", true), null);
  assert.equal(redirectFor("/app/projetos/x", true), null);
});

test("redirectFor: /auth/confirm não redireciona para login, com ou sem sessão", () => {
  assert.equal(redirectFor("/auth/confirm", false), null);
  assert.equal(redirectFor("/auth/confirm", true), null);
  assert.equal(redirectFor("/auth", false), null);
});

test("redirectFor: prefixo parecido não conta como /auth (/authorize continua protegido)", () => {
  assert.equal(redirectFor("/authorize", false), "/app/login");
  assert.equal(redirectFor("/auth-admin/x", false), "/app/login");
});

test("redirectFor: prefixo parecido não conta como /app/login ou /app/signup", () => {
  assert.equal(redirectFor("/appx", false), "/app/login");
  assert.equal(redirectFor("/app/login-x", false), "/app/login");
  assert.equal(redirectFor("/app/signup-x", false), "/app/login");
  assert.equal(redirectFor("/appx", true), null);
});

test("redirectFor: login e cadastro em /app ficam abertos para visitante", () => {
  assert.equal(redirectFor("/app/login", false), null);
  assert.equal(redirectFor("/app/signup", false), null);
});

test("redirectFor: quem já entrou sai de /app/login e /app/signup para /app", () => {
  assert.equal(redirectFor("/app/login", true), "/app");
  assert.equal(redirectFor("/app/signup", true), "/app");
});

test("redirectFor: rotas antigas sem /app não são mais públicas para visitante", () => {
  assert.equal(redirectFor("/login", false), "/app/login");
  assert.equal(redirectFor("/signup", false), "/app/login");
  assert.equal(redirectFor("/galeria", false), "/app/login");
});

test("redirectFor: um projeto pedido sem sessão vai para o login; com sessão, fica aberto", () => {
  assert.equal(redirectFor(PROJECT, false), "/app/login");
  assert.equal(redirectFor(PROJECT, true), null);
});

test("validNextPath: um caminho de projeto válido é aceito e devolvido reconstruído", () => {
  assert.equal(validNextPath(PROJECT), PROJECT);
  assert.equal(validNextPath(`${PROJECT}/`), PROJECT);
  const upper = "/app/projetos/3F2B7C1E-8A4D-4E5F-9B6A-1C2D3E4F5A6B";
  assert.equal(validNextPath(upper), upper);
});

const HOSTILE: Array<string | readonly string[] | null | undefined> = [
  "",
  "   ",
  "//evil.com",
  `//evil.com${PROJECT}`,
  "https://evil.com",
  `https://evil.com${PROJECT}`,
  "javascript:alert(1)",
  "/\\evil.com",
  "\\evil",
  "\\\\evil",
  "%2F%2Fevil.com",
  `%2Fapp%2Fprojetos%2F${UUID}`,
  `${PROJECT}/..`,
  `${PROJECT}/extra`,
  `${PROJECT}?x=1`,
  `${PROJECT}#x`,
  ` ${PROJECT}`,
  `${PROJECT}\n`,
  "/app/projetos/nao-e-uuid",
  "/app/galeria",
  "/app/login",
  "/app/signup",
  "/app",
  "/",
  undefined,
  null,
  [PROJECT],
  [PROJECT, "/app"],
];

// Um teste por valor hostil, para que cada caso que um mutante deixa passar apareça com nome próprio.
for (const value of HOSTILE) {
  test(`validNextPath recusa ${JSON.stringify(value)}`, () => {
    assert.equal(validNextPath(value), null);
    assert.equal(postLoginPath(value), "/app");
  });
}

test("postLoginPath: o projeto válido vai para o projeto; qualquer outra coisa vai para /app", () => {
  assert.equal(postLoginPath(PROJECT), PROJECT);
  assert.equal(postLoginPath(`${PROJECT}/`), PROJECT);
  assert.equal(postLoginPath("//evil.com"), "/app");
  assert.equal(postLoginPath("/app/galeria"), "/app");
  assert.equal(postLoginPath(""), "/app");
  assert.equal(postLoginPath(undefined), "/app");
  assert.equal(postLoginPath([PROJECT]), "/app");
});

test("authPathWith: login e cadastro levam next só quando ele é um projeto válido", () => {
  assert.equal(authPathWith("/app/login", PROJECT), `/app/login?next=${encodeURIComponent(PROJECT)}`);
  assert.equal(authPathWith("/app/signup", PROJECT), "/app/signup?next=%2Fapp%2Fprojetos%2F" + UUID);
  assert.equal(authPathWith("/app/signup", "//evil.com"), "/app/signup");
  assert.equal(authPathWith("/app/login", null), "/app/login");
});

test("redirectFor: /mcp é pública, com ou sem sessão, sem redirecionar", () => {
  assert.equal(redirectFor("/mcp", false), null);
  assert.equal(redirectFor("/mcp", true), null);
});

test("redirectFor: prefixo parecido com /mcp continua protegido (/mcpx e /api/mcp não mudam de regra)", () => {
  assert.equal(redirectFor("/mcpx", false), "/app/login");
  assert.equal(redirectFor("/mcpx", true), null);
  assert.equal(redirectFor("/api/mcp", false), "/app/login");
  assert.equal(redirectFor("/api/mcp", true), null);
});
