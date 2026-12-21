import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import {
  MAX_VIDEO_BYTES,
  missingVideoPaths,
  ownsVideoPaths,
  validateVideoBytes,
} from "./video-reference-uploads.ts";

// ISO BMFF: size 24, then the `ftyp` box type at byte offset 4.
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.alloc(64, 1)]);

// EBML header followed by the `webm` docType inside the first 64 bytes.
const WEBM = Buffer.concat([
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]),
  Buffer.from("webm"),
  Buffer.alloc(64, 2),
]);

const USER = "5f0c6a2e-1b7d-4c1a-9e2b-3d4f5a6b7c8d";
const OTHER = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

function ownPath(userId: string = USER, ext: string = "mp4"): string {
  return `${userId}/references/${randomUUID()}.${ext}`;
}

function refusalOf(bytes: Uint8Array): string | null {
  const checked = validateVideoBytes(bytes);
  return checked.ok ? null : checked.reason;
}

test("validateVideoBytes: an MP4 signature is accepted and stored as video/mp4 .mp4", () => {
  const checked = validateVideoBytes(new Uint8Array(MP4));

  assert.equal(checked.ok, true);
  if (!checked.ok) return;
  assert.equal(checked.video.mime, "video/mp4");
  assert.equal(checked.video.ext, "mp4");
  assert.deepEqual(Buffer.from(checked.video.bytes), MP4);
});

test("validateVideoBytes: a WebM signature with webm inside the first 64 bytes is accepted", () => {
  const checked = validateVideoBytes(new Uint8Array(WEBM));

  assert.equal(checked.ok, true);
  if (!checked.ok) return;
  assert.equal(checked.video.mime, "video/webm");
  assert.equal(checked.video.ext, "webm");
  assert.deepEqual(Buffer.from(checked.video.bytes), WEBM);
});

test("validateVideoBytes: bytes that are not MP4 or WebM are refused, whatever the upload says", () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(64)]);
  const webmDocTypeTooLate = Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
    Buffer.alloc(64, 0),
    Buffer.from("webm"),
  ]);
  // EBML without the webm docType is not enough.
  const ebmlOnly = Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
    Buffer.from("matroska"),
    Buffer.alloc(32),
  ]);
  assert.equal(refusalOf(new Uint8Array(png)), "not-video");
  assert.equal(refusalOf(new Uint8Array(webmDocTypeTooLate)), "not-video");
  assert.equal(refusalOf(new Uint8Array(ebmlOnly)), "not-video");
  // ftyp at the wrong offset is not an MP4 signature.
  assert.equal(refusalOf(Buffer.from("ftypisom")), "not-video");
  assert.equal(refusalOf(Buffer.from("hello, this is text")), "not-video");
  assert.equal(refusalOf(Buffer.alloc(64, 0)), "not-video");
});

test("validateVideoBytes: an empty file is refused as empty", () => {
  assert.equal(refusalOf(new Uint8Array(0)), "empty");
});

test("validateVideoBytes: the 25 MiB ceiling is inclusive and judged before the content", () => {
  const atLimit = Buffer.concat([MP4.subarray(0, 8), Buffer.alloc(MAX_VIDEO_BYTES - 8, 7)]);
  assert.equal(atLimit.length, MAX_VIDEO_BYTES);
  assert.equal(refusalOf(atLimit), null);

  const overByOne = Buffer.concat([MP4.subarray(0, 8), Buffer.alloc(MAX_VIDEO_BYTES - 7, 7)]);
  assert.equal(refusalOf(overByOne), "too-large");
  assert.equal(refusalOf(Buffer.alloc(MAX_VIDEO_BYTES + 1, 0)), "too-large");
});

test("ownsVideoPaths: this user's <userId>/references/<uuid>.(mp4|webm) is accepted", () => {
  assert.equal(ownsVideoPaths(USER, [ownPath(USER, "mp4")]), true);
  assert.equal(ownsVideoPaths(USER, [ownPath(USER, "webm")]), true);
  assert.equal(ownsVideoPaths(USER, [ownPath(), ownPath(USER, "webm")]), true);
  assert.equal(ownsVideoPaths(USER, []), true);
});

test("ownsVideoPaths: another user's folder is refused, even with a well-formed uuid", () => {
  assert.equal(ownsVideoPaths(USER, [ownPath(OTHER)]), false);
  assert.equal(ownsVideoPaths(USER, [`${USER}0/references/${randomUUID()}.mp4`]), false);
  assert.equal(ownsVideoPaths(USER, [`x${USER}/references/${randomUUID()}.mp4`]), false);
  // One foreign path makes the whole list fail.
  assert.equal(ownsVideoPaths(USER, [ownPath(), ownPath(OTHER)]), false);
});

test("ownsVideoPaths: path traversal and any other folder or shape are refused", () => {
  const id = randomUUID();
  assert.equal(ownsVideoPaths(USER, [`${USER}/references/../${id}.mp4`]), false);
  assert.equal(ownsVideoPaths(USER, [`${USER}/../${OTHER}/references/${id}.mp4`]), false);
  assert.equal(ownsVideoPaths(USER, [`/${USER}/references/${id}.mp4`]), false);
  assert.equal(ownsVideoPaths(USER, [`${USER}/references/${id}.mp4/x`]), false);
  assert.equal(ownsVideoPaths(USER, [`${USER}/images/${id}.mp4`]), false);
  assert.equal(ownsVideoPaths(USER, [`${USER}/references/${id}`]), false);
  assert.equal(ownsVideoPaths(USER, [`${USER}/references/.mp4`]), false);
  assert.equal(ownsVideoPaths(USER, [`${USER}/references/${id}.mp4\n`]), false);
  assert.equal(ownsVideoPaths(USER, [`${USER}/references/..%2F${id}.mp4`]), false);
});

test("ownsVideoPaths: the extension is mp4 or webm and the uuid is the lower-case randomUUID shape", () => {
  const id = randomUUID();
  assert.equal(ownsVideoPaths(USER, [`${USER}/references/${id}.mov`]), false);
  assert.equal(ownsVideoPaths(USER, [`${USER}/references/${id}.MP4`]), false);
  assert.equal(ownsVideoPaths(USER, [`${USER}/references/${id}.WEBM`]), false);
  assert.equal(ownsVideoPaths(USER, [`${USER}/references/${id}.mp4.exe`]), false);
  assert.equal(ownsVideoPaths(USER, [`${USER}/references/${id}mp4`]), false);
  assert.equal(ownsVideoPaths(USER, [`${USER}/references/${id.toUpperCase()}.mp4`]), false);
  assert.equal(ownsVideoPaths(USER, [`${USER}/references/not-a-uuid.mp4`]), false);
});

test("ownsVideoPaths: the user id is matched literally, not read as a regular expression", () => {
  const dotted = "u.s+r";
  assert.equal(ownsVideoPaths(dotted, [`${dotted}/references/${randomUUID()}.mp4`]), true);
  assert.equal(ownsVideoPaths(dotted, [`uxsssr/references/${randomUUID()}.mp4`]), false);
});

function fakeBucket(existing: readonly string[]) {
  const asked: string[] = [];
  return {
    asked,
    bucket: {
      async exists(path: string) {
        asked.push(path);
        return { data: existing.includes(path), error: null };
      },
    },
  };
}

test("missingVideoPaths: the paths without an object come back in the order given", async () => {
  const a = ownPath();
  const b = ownPath(USER, "webm");
  const c = ownPath();
  const { bucket, asked } = fakeBucket([a, c]);

  assert.deepEqual(await missingVideoPaths([a, b, c], bucket), [b]);
  assert.deepEqual(asked, [a, b, c]);
  assert.deepEqual(await missingVideoPaths([c, a], fakeBucket([a, c]).bucket), []);
  assert.deepEqual(await missingVideoPaths([b, a], fakeBucket([a]).bucket), [b]);
  assert.deepEqual(await missingVideoPaths([], bucket), []);
});

test("missingVideoPaths: a Storage failure other than not-found rejects, it is not read as missing", async () => {
  const broken = {
    async exists(): Promise<{ data: boolean; error: unknown }> {
      throw new Error("storage unavailable");
    },
  };
  await assert.rejects(missingVideoPaths([ownPath()], broken), /storage unavailable/);
});
