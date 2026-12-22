import assert from "node:assert/strict";
import { test } from "node:test";

import { MAX_IMAGE_BYTES } from "../../media-upload.ts";
import { ASSET_NOT_IMAGE, ASSET_TOO_LARGE, checkAssetImage } from "./element-assets.ts";

function png(size: number): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47]);
  return bytes;
}

test("checkAssetImage aceita imagem até 5 MB", () => {
  const checked = checkAssetImage(png(MAX_IMAGE_BYTES));
  assert.equal(checked.ok, true);
});

test("checkAssetImage recusa imagem acima de 5 MB", () => {
  assert.deepEqual(checkAssetImage(png(MAX_IMAGE_BYTES + 1)), { ok: false, message: ASSET_TOO_LARGE });
});

test("checkAssetImage recusa o que não é imagem", () => {
  assert.deepEqual(checkAssetImage(new Uint8Array([1, 2, 3, 4])), { ok: false, message: ASSET_NOT_IMAGE });
});
