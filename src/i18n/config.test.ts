import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveLocale } from "./config.ts";

test("cookie wins over Accept-Language", () => {
  assert.equal(resolveLocale("es-ES", "en-US"), "es-ES");
});

test("Accept-Language honours quality and matches by language", () => {
  assert.equal(resolveLocale(undefined, "fr, es-AR;q=0.8, en;q=0.9"), "en-US");
  assert.equal(resolveLocale("xx", "es"), "es-ES");
});

test("falls back to pt-BR", () => {
  assert.equal(resolveLocale(null, "fr-FR"), "pt-BR");
  assert.equal(resolveLocale(), "pt-BR");
});
