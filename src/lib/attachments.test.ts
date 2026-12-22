import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MAX_ATTACHMENTS,
  MAX_REQUEST_MEDIA_CHARS,
  isImageType,
  totalMediaChars,
  validAttachments,
} from "./attachments.ts";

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

test("totalMediaChars sums the characters of every list, not only the first", () => {
  assert.equal(totalMediaChars(), 0);
  assert.equal(totalMediaChars([], []), 0);
  assert.equal(totalMediaChars(["abc"], ["de"]), 5);
  assert.equal(totalMediaChars(["abc"], ["de"], ["fghi"]), 9);
});

test("the request budget covers attachments and frame images together", () => {
  const chars = (n: number) => "A".repeat(n);
  // Exactly at the budget: allowed.
  assert.equal(totalMediaChars([chars(6_000_000)], [chars(3_000_000)]) <= MAX_REQUEST_MEDIA_CHARS, true);
  // One character over, with the excess in the frame images alone: refused.
  assert.equal(totalMediaChars([chars(6_000_000)], [chars(3_000_001)]) > MAX_REQUEST_MEDIA_CHARS, true);
  // Attachments alone can also exceed it.
  assert.equal(totalMediaChars([chars(MAX_REQUEST_MEDIA_CHARS + 1)], []) > MAX_REQUEST_MEDIA_CHARS, true);
});
