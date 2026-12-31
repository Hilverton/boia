import assert from "node:assert/strict";
import test from "node:test";

import { safeNextPath } from "./safe-next.ts";

test("safeNextPath: aceita a tela de consentimento, com ou sem query", () => {
  assert.equal(
    safeNextPath("/oauth/consent?authorization_id=abc"),
    "/oauth/consent?authorization_id=abc",
  );
  assert.equal(safeNextPath("/oauth/consent"), "/oauth/consent");
});

test("safeNextPath: rejeita URLs absolutas e protocol-relative (open redirect)", () => {
  assert.equal(safeNextPath("//evil.com"), null);
  assert.equal(safeNextPath("/\\evil"), null);
  assert.equal(safeNextPath("https://evil.com"), null);
  assert.equal(safeNextPath("https://evil.com/oauth/consent"), null);
  assert.equal(safeNextPath("javascript:alert(1)"), null);
});

test("safeNextPath: rejeita outros caminhos internos e valores vazios", () => {
  assert.equal(safeNextPath("/login"), null);
  assert.equal(safeNextPath("/"), null);
  assert.equal(safeNextPath("/oauth/consent//x"), null);
  assert.equal(safeNextPath("/oauth/consentX"), null);
  assert.equal(safeNextPath(""), null);
  assert.equal(safeNextPath(null), null);
  assert.equal(safeNextPath(undefined), null);
});

test("safeNextPath: rejeita barra dupla ou contrabarra dentro da query e dois-pontos antes da query", () => {
  assert.equal(safeNextPath("/oauth/consent?next=//evil.com"), null);
  assert.equal(safeNextPath("/oauth/consent?next=\\evil"), null);
  assert.equal(safeNextPath("/oauth/consent:x?authorization_id=abc"), null);
});

test("safeNextPath: rejeita espaços e caracteres de controle", () => {
  assert.equal(safeNextPath(" /oauth/consent"), null);
  assert.equal(safeNextPath("/oauth/consent?x=1 y"), null);
  assert.equal(safeNextPath("/\t/evil.com"), null);
  assert.equal(safeNextPath("/oauth/consent\n//evil.com"), null);
});
