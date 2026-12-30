import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import {
  audioTaskInputs,
  audioTaskTarget,
  gateAudioReferences,
  MAX_AUDIO_BYTES,
  missingAudioPaths,
  ownsAudioPaths,
  urlsInPathOrder,
  validateAudioBytes,
} from "./audio-references.ts";

// An ID3v2 header followed by filler: the tag signature is what the check looks for.
const ID3_MP3 = Buffer.concat([
  Buffer.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]),
  Buffer.alloc(64, 1),
]);

// An MPEG-1 Layer III frame header (0xFF 0xFB) without any tag.
const FRAME_MP3 = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(64, 2)]);

const USER = "5f0c6a2e-1b7d-4c1a-9e2b-3d4f5a6b7c8d";
const OTHER = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

function ownPath(userId: string = USER): string {
  return `${userId}/references/${randomUUID()}.mp3`;
}

/** The reason a byte check refuses, or null when it accepts. */
function refusalOf(bytes: Uint8Array): string | null {
  const checked = validateAudioBytes(bytes);
  return checked.ok ? null : checked.reason;
}

test("validateAudioBytes: an MP3 that starts with an ID3 tag is accepted, stored as audio/mpeg .mp3", () => {
  const checked = validateAudioBytes(new Uint8Array(ID3_MP3));

  assert.equal(checked.ok, true);
  if (!checked.ok) return;
  assert.equal(checked.audio.mime, "audio/mpeg");
  assert.equal(checked.audio.ext, "mp3");
  assert.deepEqual(Buffer.from(checked.audio.bytes), ID3_MP3);
});

test("validateAudioBytes: an MPEG frame sync is accepted (0xFF then three set bits)", () => {
  assert.equal(refusalOf(new Uint8Array(FRAME_MP3)), null);
  // The second byte only needs its top three bits set.
  assert.equal(refusalOf(Buffer.from([0xff, 0xe2, 0x00, 0x00])), null);
  // 0xC0 has only two of the three bits: not a frame sync.
  assert.equal(refusalOf(Buffer.from([0xff, 0xc0, 0x00, 0x00])), "not-mp3");
});

test("validateAudioBytes: bytes that are not an MP3 are refused, whatever the upload says it is", () => {
  const wav = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVE"), Buffer.alloc(32)]);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(32)]);
  assert.equal(refusalOf(wav), "not-mp3");
  assert.equal(refusalOf(png), "not-mp3");
  assert.equal(refusalOf(Buffer.from("hello, this is text")), "not-mp3");
  assert.equal(refusalOf(Buffer.alloc(64, 0)), "not-mp3");
  // A sync word with the top bits clear is not a frame.
  assert.equal(refusalOf(Buffer.from([0xff, 0x00, 0x00, 0x00])), "not-mp3");
  // A truncated or different tag name does not match.
  assert.equal(refusalOf(Buffer.from("ID")), "not-mp3");
  assert.equal(refusalOf(Buffer.from("ID4\x04\x00\x00")), "not-mp3");
});

test("validateAudioBytes: an empty file is refused as empty", () => {
  assert.equal(refusalOf(new Uint8Array(0)), "empty");
});

test("validateAudioBytes: the 4 MiB ceiling on the bytes read is inclusive", () => {
  const atLimit = Buffer.concat([ID3_MP3.subarray(0, 3), Buffer.alloc(MAX_AUDIO_BYTES - 3, 7)]);
  assert.equal(atLimit.length, MAX_AUDIO_BYTES);
  assert.equal(refusalOf(atLimit), null);

  // One byte over: refused as too large, whatever the content.
  const overByOne = Buffer.concat([ID3_MP3.subarray(0, 3), Buffer.alloc(MAX_AUDIO_BYTES - 2, 7)]);
  assert.equal(refusalOf(overByOne), "too-large");
});

test("validateAudioBytes: the size is judged before the content, so an oversized non-MP3 is too-large", () => {
  assert.equal(refusalOf(Buffer.alloc(MAX_AUDIO_BYTES + 1, 0)), "too-large");
});

test("ownsAudioPaths: this user's <userId>/references/<uuid>.mp3 is accepted, and so is an empty list", () => {
  assert.equal(ownsAudioPaths(USER, [ownPath()]), true);
  assert.equal(ownsAudioPaths(USER, [ownPath(), ownPath()]), true);
  assert.equal(ownsAudioPaths(USER, []), true);
});

test("ownsAudioPaths: another user's folder is refused, even with a well-formed uuid", () => {
  assert.equal(ownsAudioPaths(USER, [ownPath(OTHER)]), false);
  // The user id must be the whole first segment, not a prefix or a suffix of it.
  assert.equal(ownsAudioPaths(USER, [`${USER}0/references/${randomUUID()}.mp3`]), false);
  assert.equal(ownsAudioPaths(USER, [`x${USER}/references/${randomUUID()}.mp3`]), false);
  // One foreign path makes the whole list fail.
  assert.equal(ownsAudioPaths(USER, [ownPath(), ownPath(OTHER)]), false);
});

test("ownsAudioPaths: path traversal and any other folder or shape are refused", () => {
  const id = randomUUID();
  assert.equal(ownsAudioPaths(USER, [`${USER}/references/../${id}.mp3`]), false);
  assert.equal(ownsAudioPaths(USER, [`${USER}/../${OTHER}/references/${id}.mp3`]), false);
  assert.equal(
    ownsAudioPaths(USER, [`${USER}/references/${id}/../../${OTHER}/references/${id}.mp3`]),
    false,
  );
  assert.equal(ownsAudioPaths(USER, [`/${USER}/references/${id}.mp3`]), false);
  assert.equal(ownsAudioPaths(USER, [`${USER}/references/${id}.mp3/x`]), false);
  assert.equal(ownsAudioPaths(USER, [`${USER}/images/${id}.mp3`]), false);
  assert.equal(ownsAudioPaths(USER, [`${USER}/references/${id}`]), false);
  assert.equal(ownsAudioPaths(USER, [`${USER}/references/.mp3`]), false);
  assert.equal(ownsAudioPaths(USER, [`${USER}/references/${id}.mp3\n`]), false);
  assert.equal(ownsAudioPaths(USER, [`${USER}/references/..%2F${id}.mp3`]), false);
});

test("ownsAudioPaths: the extension is .mp3 and the uuid is the lower-case randomUUID shape", () => {
  const id = randomUUID();
  assert.equal(ownsAudioPaths(USER, [`${USER}/references/${id}.wav`]), false);
  assert.equal(ownsAudioPaths(USER, [`${USER}/references/${id}.MP3`]), false);
  assert.equal(ownsAudioPaths(USER, [`${USER}/references/${id}.mp3.exe`]), false);
  assert.equal(ownsAudioPaths(USER, [`${USER}/references/${id}mp3`]), false);
  assert.equal(ownsAudioPaths(USER, [`${USER}/references/${id.toUpperCase()}.mp3`]), false);
  assert.equal(ownsAudioPaths(USER, [`${USER}/references/not-a-uuid.mp3`]), false);
});

test("ownsAudioPaths: the user id is matched literally, not read as a regular expression", () => {
  const dotted = "u.s+r";
  assert.equal(ownsAudioPaths(dotted, [`${dotted}/references/${randomUUID()}.mp3`]), true);
  // `.` and `+` are not wildcards: a path that only matches as a regular expression is refused.
  assert.equal(ownsAudioPaths(dotted, [`uxsssr/references/${randomUUID()}.mp3`]), false);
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

test("missingAudioPaths: the paths without an object come back in the order given", async () => {
  const a = ownPath();
  const b = ownPath();
  const c = ownPath();
  const { bucket, asked } = fakeBucket([a, c]);

  assert.deepEqual(await missingAudioPaths([a, b, c], bucket), [b]);
  assert.deepEqual(asked, [a, b, c]);
  assert.deepEqual(await missingAudioPaths([c, a], fakeBucket([a, c]).bucket), []);
  assert.deepEqual(await missingAudioPaths([b, a], fakeBucket([a]).bucket), [b]);
  assert.deepEqual(await missingAudioPaths([], bucket), []);
});

test("missingAudioPaths: a Storage failure other than not-found rejects, it is not read as missing", async () => {
  const broken = {
    async exists(): Promise<{ data: boolean; error: unknown }> {
      throw new Error("storage unavailable");
    },
  };
  await assert.rejects(missingAudioPaths([ownPath()], broken), /storage unavailable/);
});

test("audioTaskTarget: a list input is preferred, a single input takes one file", () => {
  assert.deepEqual(audioTaskTarget({ referenceAudios: { type: "array", maxItems: 3 } }), {
    field: "referenceAudios",
    maxItems: 3,
  });
  assert.deepEqual(audioTaskTarget({ referenceAudios: { type: "array" } }), {
    field: "referenceAudios",
    maxItems: null,
  });
  assert.deepEqual(audioTaskTarget({ audio: { type: "string" } }), { field: "audio", maxItems: 1 });
  assert.deepEqual(
    audioTaskTarget({ audio: { type: "string" }, referenceAudios: { type: "array", maxItems: 2 } }),
    { field: "referenceAudios", maxItems: 2 },
  );
  assert.equal(audioTaskTarget({ referenceImages: { type: "array" } }), null);
});

test("gateAudioReferences: a model without an audio input refuses audio", () => {
  assert.deepEqual(gateAudioReferences({ referenceImages: { type: "array" } }, 1), {
    ok: false,
    error: "Este modelo não aceita áudio de referência.",
  });
});

test("gateAudioReferences: referenceAudios honours its maxItems", () => {
  const inputs = { referenceAudios: { type: "array" as const, maxItems: 2 } };
  assert.equal(gateAudioReferences(inputs, 2).ok, true);
  assert.deepEqual(gateAudioReferences(inputs, 3), {
    ok: false,
    error: "Muitos áudios de referência para este modelo.",
  });
  // No maxItems in the schema: only the route's own limit of 5 applies.
  assert.equal(gateAudioReferences({ referenceAudios: { type: "array" } }, 5).ok, true);
});

test("gateAudioReferences: a single audio input takes exactly one file", () => {
  const inputs = { audio: { type: "string" as const } };
  const one = gateAudioReferences(inputs, 1);
  assert.equal(one.ok, true);
  assert.equal(one.ok && one.target.field, "audio");
  assert.deepEqual(gateAudioReferences(inputs, 2), {
    ok: false,
    error: "Este modelo aceita apenas um áudio de referência.",
  });
});

test("audioTaskInputs: a list goes as referenceAudios, a single file as audio", () => {
  const list = { field: "referenceAudios" as const, maxItems: null };
  const single = { field: "audio" as const, maxItems: 1 };

  assert.deepEqual(audioTaskInputs(list, ["https://a/1.mp3", "https://a/2.mp3"]), {
    referenceAudios: ["https://a/1.mp3", "https://a/2.mp3"],
  });
  assert.deepEqual(audioTaskInputs(single, ["https://a/1.mp3"]), { audio: "https://a/1.mp3" });
});

test("urlsInPathOrder: URLs follow the paths, and one missing signature fails the whole set", () => {
  // The map is built in the reverse order on purpose: the result must follow the paths.
  const signed = new Map([
    ["u/references/b.mp3", "https://signed/b"],
    ["u/references/a.mp3", "https://signed/a"],
  ]);

  assert.deepEqual(urlsInPathOrder(["u/references/a.mp3", "u/references/b.mp3"], signed), [
    "https://signed/a",
    "https://signed/b",
  ]);
  assert.equal(urlsInPathOrder(["u/references/a.mp3", "u/references/c.mp3"], signed), null);
  assert.deepEqual(urlsInPathOrder([], signed), []);
});
