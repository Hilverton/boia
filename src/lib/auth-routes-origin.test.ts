import assert from "node:assert/strict";
import test from "node:test";

import { isSameOrigin } from "./auth-routes-origin.ts";

const check = (values: Record<string, string>, requireOrigin = false) =>
  isSameOrigin(new Headers(values), { requireOrigin });

test("mesma origem: caixa e porta padrão não importam", () => {
  assert.equal(check({ host: "app.test", origin: "https://app.test" }), true);
  assert.equal(check({ host: "APP.test:443", origin: "https://app.test" }), true);
  assert.equal(check({ host: "localhost:3000", origin: "http://localhost:3000" }), true);
});

test("Origin ausente só passa quando não é exigido; sem Host, recusa", () => {
  assert.equal(check({ host: "app.test" }), true);
  assert.equal(check({ host: "app.test" }, true), false);
  assert.equal(check({ origin: "https://app.test" }), false);
});

test("outro host, outra porta ou Origin malformado são recusados", () => {
  for (const origin of [
    "https://evil.test",
    "https://app.test:8443",
    "https://app.test/",
    "https://u@app.test",
    "null",
    "",
    "file://",
  ]) {
    assert.equal(check({ host: "app.test", origin }), false, origin);
  }
});
