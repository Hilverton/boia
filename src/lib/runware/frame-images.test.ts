import assert from "node:assert/strict";
import test from "node:test";

import {
  buildFrameImageInputs,
  frameImageLimit,
  frameImageLabel,
  validateFrameImageCount,
} from "./frame-images.ts";

test("frameImageLimit caps the schema at first and last frame", () => {
  assert.equal(frameImageLimit(undefined), 2);
  assert.equal(frameImageLimit({ type: "array", maxItems: 1 }), 1);
  assert.equal(frameImageLimit({ type: "array", maxItems: 2 }), 2);
  assert.equal(frameImageLimit({ type: "array", maxItems: 5 }), 2);
});

test("validateFrameImageCount rejects empty and above-limit counts", () => {
  assert.equal(
    validateFrameImageCount(0, undefined),
    "Escolha pelo menos o primeiro quadro.",
  );
  assert.equal(
    validateFrameImageCount(2, { type: "array", maxItems: 1 }),
    "Este modelo aceita só o primeiro quadro.",
  );
  assert.equal(
    validateFrameImageCount(3, { type: "array", maxItems: 2 }),
    "Máximo de 2 quadros para este modelo.",
  );
});

test("validateFrameImageCount honours minItems", () => {
  assert.equal(
    validateFrameImageCount(1, { type: "array", minItems: 2, maxItems: 2 }),
    "Este modelo precisa de 2 quadros.",
  );
  assert.equal(
    validateFrameImageCount(2, { type: "array", minItems: 2, maxItems: 2 }),
    null,
  );
});

test("buildFrameImageInputs labels the first image as first and the second as last", () => {
  assert.deepEqual(buildFrameImageInputs(["a", "b"]), [
    { image: "a", frame: "first" },
    { image: "b", frame: "last" },
  ]);
  assert.deepEqual(buildFrameImageInputs(["a"]), [{ image: "a", frame: "first" }]);
});

test("buildFrameImageInputs drops what the model does not accept", () => {
  assert.deepEqual(
    buildFrameImageInputs(["a", "b"], { type: "array", maxItems: 1 }),
    [{ image: "a", frame: "first" }],
  );
});

test("frameImageLabel names the two slots", () => {
  assert.equal(frameImageLabel(0), "Primeiro quadro");
  assert.equal(frameImageLabel(1), "Último quadro");
});
