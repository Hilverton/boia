import assert from "node:assert/strict";
import { test } from "node:test";

import { MAX_ATTACHMENTS, isImageType, validAttachments } from "./attachments.ts";

const PNG = "data:image/png;base64,iVBORw0KGgo=";

test("isImageType", () => {
  assert.equal(isImageType("image/png"), true);
  assert.equal(isImageType("text/plain"), false);
});

test("validAttachments accepts image data URLs within limits", () => {
  assert.equal(validAttachments([]), true);
  assert.equal(validAttachments([PNG, "data:image/webp;base64,AAAA"]), true);
});

test("validAttachments rejects other types, urls and too many", () => {
  assert.equal(validAttachments(["data:text/html;base64,AAAA"]), false);
  assert.equal(validAttachments(["https://example.com/a.png"]), false);
  assert.equal(validAttachments(Array(MAX_ATTACHMENTS + 1).fill(PNG)), false);
  assert.equal(validAttachments(["data:image/png;base64," + "A".repeat(9_000_001)]), false);
});
