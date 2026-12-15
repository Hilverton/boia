import assert from "node:assert/strict";
import test from "node:test";

import type { Constraint } from "@/types";

import { imageFactsFromDataUrl } from "./image-facts.ts";
import { attachmentImageFacts, validateInputImages } from "./runware/constraints.ts";

// Small real image data URLs (generated for these tests), plus header-level
// fixtures for the two WebP variants the parser also understands.
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAADklEQVR4nGNoAAMGFAoAXpUJAdY1eq0AAAAASUVORK5CYII=";
const JPEG = "data:image/jpeg;base64,/9j/2wBDABAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP//Z";
const WEBP_VP8L = "data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==";
const WEBP_VP8 = "data:image/webp;base64,UklGRiAAAABXRUJQVlA4IBQAAAAAAACdASoCAAMAAAAAAAAAAAAAAA==";
const WEBP_VP8X = "data:image/webp;base64,UklGRhgAAABXRUJQVlA4WAwAAAAQAAAAAQAAAgAAAAA=";

test("PNG: bytes and IHDR dimensions", () => {
  assert.deepEqual(imageFactsFromDataUrl(PNG), { bytes: 71, width: 2, height: 3 });
});

test("JPEG: bytes and SOF0 dimensions", () => {
  assert.deepEqual(imageFactsFromDataUrl(JPEG), { bytes: 141, width: 1, height: 1 });
});

test("WebP VP8L: bytes and packed dimensions", () => {
  assert.deepEqual(imageFactsFromDataUrl(WEBP_VP8L), { bytes: 34, width: 1, height: 1 });
});

test("WebP VP8: bytes and keyframe dimensions", () => {
  assert.deepEqual(imageFactsFromDataUrl(WEBP_VP8), { bytes: 40, width: 2, height: 3 });
});

test("WebP VP8X: bytes and canvas dimensions", () => {
  assert.deepEqual(imageFactsFromDataUrl(WEBP_VP8X), { bytes: 32, width: 2, height: 3 });
});

test("invalid data URLs and unknown formats have no facts", () => {
  assert.equal(imageFactsFromDataUrl(""), null);
  assert.equal(imageFactsFromDataUrl("https://example.com/a.png"), null);
  assert.equal(imageFactsFromDataUrl("data:image/png;base64,@@@@"), null);
  assert.equal(imageFactsFromDataUrl("data:image/png;base64,A"), null);
  assert.equal(imageFactsFromDataUrl("data:image/gif;base64,AAAA"), null);
  assert.equal(imageFactsFromDataUrl("data:image/png;base64,QUJD"), null);
});

test("an attachment above maximum is refused and one within limits is accepted", () => {
  const overLimit: Constraint[] = [
    {
      operation: "fileSize",
      parameters: ["inputs.referenceImages"],
      maximum: 70,
      scope: "each",
    },
  ];
  const withinLimit: Constraint[] = [
    {
      operation: "fileSize",
      parameters: ["inputs.referenceImages"],
      maximum: 72,
      scope: "each",
    },
  ];

  const refused = validateInputImages(
    overLimit,
    "referenceImages",
    attachmentImageFacts([PNG], imageFactsFromDataUrl),
  );
  assert.equal(refused.length, 1);
  assert.equal(refused[0].operation, "fileSize");
  assert.equal(refused[0].bound, "maximum");
  assert.equal(refused[0].actual, 71);
  assert.equal(refused[0].message, "Imagem 1: tamanho do arquivo 71 bytes acima do máximo de 70 bytes.");

  const accepted = validateInputImages(
    withinLimit,
    "referenceImages",
    attachmentImageFacts([PNG], imageFactsFromDataUrl),
  );
  assert.deepEqual(accepted, []);
});

test("attachments with unknown facts are left to the model", () => {
  const dimensions: Constraint[] = [
    {
      operation: "width",
      parameters: ["inputs.referenceImages"],
      minimum: 128,
      scope: "each",
    },
  ];

  // The GIF is ignored by the pattern; the PNG below 128 px does violate.
  const facts = attachmentImageFacts(
    ["data:image/gif;base64,AAAA", PNG],
    imageFactsFromDataUrl,
  );
  assert.deepEqual(facts, [{}, { bytes: 71, width: 2, height: 3 }]);

  const violations = validateInputImages(dimensions, "referenceImages", facts);
  assert.equal(violations.length, 1);
  assert.equal(violations[0].index, 1);
  assert.match(violations[0].message, /^Imagem 2: /);
});
