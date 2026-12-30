import assert from "node:assert/strict";
import { test } from "node:test";

import {
  AUDIO_REFERENCE_HARD_CAP,
  AUDIO_REFERENCE_MAX_BYTES,
  AUDIO_SIZE_MESSAGE,
  AUDIO_TYPE_MESSAGE,
  audioDataUrlToBlob,
  audioFileError,
  audioReferenceLimit,
  formatAudioDuration,
  isAudioCandidate,
} from "./audio-reference.ts";

const MP3 = { name: "trilha.mp3", type: "audio/mpeg", size: 1_000 };

test("audioFileError accepts an mp3 within the size limit", () => {
  assert.equal(audioFileError(MP3), null);
  assert.equal(audioFileError({ ...MP3, size: AUDIO_REFERENCE_MAX_BYTES }), null);
});

test("audioFileError rejects other types and extensions with the type message", () => {
  assert.equal(audioFileError({ name: "a.wav", type: "audio/wav", size: 10 }), AUDIO_TYPE_MESSAGE);
  assert.equal(audioFileError({ name: "a.mp3", type: "audio/mp3", size: 10 }), AUDIO_TYPE_MESSAGE);
  assert.equal(audioFileError({ name: "a.mp3", type: "", size: 10 }), AUDIO_TYPE_MESSAGE);
  // The MIME type is audio/mpeg but the name is not .mp3
  assert.equal(audioFileError({ name: "a.wav", type: "audio/mpeg", size: 10 }), AUDIO_TYPE_MESSAGE);
  assert.equal(audioFileError({ name: "a.png", type: "image/png", size: 10 }), AUDIO_TYPE_MESSAGE);
});

test("audioFileError rejects files over 4 MiB with the size message", () => {
  assert.equal(
    audioFileError({ ...MP3, size: AUDIO_REFERENCE_MAX_BYTES + 1 }),
    AUDIO_SIZE_MESSAGE,
  );
  // A wrong type is reported before the size
  assert.equal(
    audioFileError({ name: "a.wav", type: "audio/wav", size: AUDIO_REFERENCE_MAX_BYTES + 1 }),
    AUDIO_TYPE_MESSAGE,
  );
});

test("isAudioCandidate looks at the MIME type and the .mp3 name", () => {
  assert.equal(isAudioCandidate({ name: "a.wav", type: "audio/wav" }), true);
  assert.equal(isAudioCandidate({ name: "a.MP3", type: "" }), true);
  assert.equal(isAudioCandidate({ name: "a.png", type: "image/png" }), false);
  assert.equal(isAudioCandidate({ name: "a.pdf", type: "application/pdf" }), false);
});

test("formatAudioDuration renders m:ss and drops the fraction", () => {
  assert.equal(formatAudioDuration(0), "0:00");
  assert.equal(formatAudioDuration(13.9), "0:13");
  assert.equal(formatAudioDuration(59.99), "0:59");
  assert.equal(formatAudioDuration(65), "1:05");
  assert.equal(formatAudioDuration(600), "10:00");
});

test("formatAudioDuration returns null without a usable duration", () => {
  assert.equal(formatAudioDuration(undefined), null);
  assert.equal(formatAudioDuration(Number.NaN), null);
  assert.equal(formatAudioDuration(Number.POSITIVE_INFINITY), null);
  assert.equal(formatAudioDuration(-1), null);
});

test("audioReferenceLimit is null when the model declares no audio input", () => {
  assert.equal(audioReferenceLimit({}), null);
  assert.equal(audioReferenceLimit({ referenceImages: { maxItems: 4 } }), null);
});

test("audioReferenceLimit reads referenceAudios.maxItems, capped at the hard limit", () => {
  assert.equal(audioReferenceLimit({ referenceAudios: { maxItems: 3 } }), 3);
  assert.equal(audioReferenceLimit({ referenceAudios: {} }), AUDIO_REFERENCE_HARD_CAP);
  assert.equal(audioReferenceLimit({ referenceAudios: { maxItems: 9 } }), AUDIO_REFERENCE_HARD_CAP);
  assert.equal(audioReferenceLimit({ referenceAudios: { maxItems: 0 } }), null);
});

test("audioReferenceLimit takes one file for a single audio input", () => {
  assert.equal(audioReferenceLimit({ audio: {} }), 1);
  // referenceAudios wins when both are declared
  assert.equal(audioReferenceLimit({ audio: {}, referenceAudios: { maxItems: 2 } }), 2);
});

test("audioDataUrlToBlob returns the decoded bytes as an audio/mpeg Blob", async () => {
  // "ID3" in base64 is "SUQz"
  const blob = audioDataUrlToBlob("data:audio/mpeg;base64,SUQz");
  assert.equal(blob.type, "audio/mpeg");
  assert.equal(blob.size, 3);
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [0x49, 0x44, 0x33]);
});

test("audioDataUrlToBlob keeps every byte of a larger file, padding included", async () => {
  const bytes = Uint8Array.from({ length: 1_001 }, (_, i) => (i * 37) % 256);
  const base64 = Buffer.from(bytes).toString("base64");
  const blob = audioDataUrlToBlob(`data:audio/mpeg;base64,${base64}`);
  assert.equal(blob.size, bytes.length);
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [...bytes]);
});

test("audioDataUrlToBlob rejects anything that is not a base64 data URL", () => {
  // The message pins the guard itself: without it, `atob` or a TypeError would reject these.
  const guard = { message: "unexpected audio data URL" };
  assert.throws(() => audioDataUrlToBlob("https://example.com/trilha.mp3"), guard);
  assert.throws(() => audioDataUrlToBlob("data:audio/mpeg,raw-text"), guard);
  assert.throws(() => audioDataUrlToBlob("data:audio/mpeg;base64,@@@"), guard);
});
