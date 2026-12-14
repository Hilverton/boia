import assert from "node:assert/strict";
import test from "node:test";

import { suggestElementDescription, suggestElementName } from "./element-seed.ts";

test("a short prompt becomes the element name", () => {
  assert.equal(suggestElementName("Rick na praia"), "Rick na praia");
});

test("only the first four words are kept", () => {
  assert.equal(
    suggestElementName("um gato preto sentado numa janela antiga ao entardecer"),
    "Um gato preto sentado",
  );
});

test("a handle in the middle of the prompt is removed", () => {
  assert.equal(suggestElementName("Rick @rick01 na praia"), "Rick na praia");
});

test("a handle at the start of the prompt is removed", () => {
  assert.equal(suggestElementName("@rick01 Rick na praia"), "Rick na praia");
});

test("a prompt with only a handle falls back to the default name", () => {
  assert.equal(suggestElementName("@rick01"), "Novo elemento");
  assert.equal(suggestElementName("   @rick01   "), "Novo elemento");
});

test("trailing punctuation is removed", () => {
  assert.equal(suggestElementName("Rick na praia!"), "Rick na praia");
  assert.equal(suggestElementName("Rick na praia???"), "Rick na praia");
});

test("a name longer than 40 characters is cut", () => {
  const name = suggestElementName(
    "fotografia detalhada personagem medievais",
  );

  assert.equal(name.length, 40);
  assert.equal(name, "Fotografia detalhada personagem medievai");
});

test("line breaks and repeated spaces collapse into single spaces", () => {
  assert.equal(
    suggestElementName("Rick\nna   praia\r\n  ao sol"),
    "Rick na praia ao",
  );
});

test("the description keeps the prompt trimmed", () => {
  assert.equal(suggestElementDescription("  Rick na praia  "), "Rick na praia");
});

test("a description longer than 1000 characters is cut", () => {
  const description = suggestElementDescription("a".repeat(1200));

  assert.equal(description.length, 1000);
  assert.equal(description, "a".repeat(1000));
});

test("an email address is kept as part of the name", () => {
  assert.equal(suggestElementName("foto de someone@example.com"), "Foto de someone@example.com");
});

test("a name is not cut in the middle of an emoji", () => {
  const name = suggestElementName(`${"a".repeat(39)}\u{1F600} b`);
  assert.equal(name.length, 39 + 0);
  assert.ok(!/[\uD800-\uDBFF]$/.test(name));
});

test("a description is not cut in the middle of an emoji", () => {
  const description = suggestElementDescription(`${"a".repeat(999)}\u{1F600}`);
  assert.equal(description.length, 999);
  assert.ok(!/[\uD800-\uDBFF]$/.test(description));
});
