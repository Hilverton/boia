import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatVideoDuration,
  isVideoCandidate,
  VIDEO_REFERENCE_MAX_BYTES,
  VIDEO_SIZE_MESSAGE,
  VIDEO_TYPE_MESSAGE,
  videoFileError,
} from "./video-reference.ts";

const MP4 = { name: "cena.mp4", type: "video/mp4", size: 1_000 };
const WEBM = { name: "cena.webm", type: "video/webm", size: 1_000 };

test("videoFileError accepts mp4 and webm within the size limit", () => {
  assert.equal(videoFileError(MP4), null);
  assert.equal(videoFileError(WEBM), null);
  assert.equal(videoFileError({ ...MP4, size: VIDEO_REFERENCE_MAX_BYTES }), null);
});

test("videoFileError rejects other videos and mismatched extensions with the type message", () => {
  assert.equal(videoFileError({ name: "a.mov", type: "video/quicktime", size: 10 }), VIDEO_TYPE_MESSAGE);
  assert.equal(videoFileError({ name: "a.avi", type: "video/x-msvideo", size: 10 }), VIDEO_TYPE_MESSAGE);
  assert.equal(videoFileError({ name: "a.mp4", type: "", size: 10 }), VIDEO_TYPE_MESSAGE);
  // MIME and extension must agree: a webm name with an mp4 MIME is refused.
  assert.equal(videoFileError({ name: "a.webm", type: "video/mp4", size: 10 }), VIDEO_TYPE_MESSAGE);
  assert.equal(videoFileError({ name: "a.mp4", type: "video/webm", size: 10 }), VIDEO_TYPE_MESSAGE);
  assert.equal(videoFileError({ name: "a.png", type: "image/png", size: 10 }), VIDEO_TYPE_MESSAGE);
});

test("videoFileError rejects files over 25 MiB with the size message", () => {
  assert.equal(
    videoFileError({ ...MP4, size: VIDEO_REFERENCE_MAX_BYTES + 1 }),
    VIDEO_SIZE_MESSAGE,
  );
  // A wrong type is reported before the size
  assert.equal(
    videoFileError({ name: "a.mov", type: "video/quicktime", size: VIDEO_REFERENCE_MAX_BYTES + 1 }),
    VIDEO_TYPE_MESSAGE,
  );
});

test("isVideoCandidate looks at the MIME type and the .mp4/.webm names", () => {
  assert.equal(isVideoCandidate({ name: "a.mov", type: "video/quicktime" }), true);
  assert.equal(isVideoCandidate({ name: "a.MP4", type: "" }), true);
  assert.equal(isVideoCandidate({ name: "a.Webm", type: "" }), true);
  assert.equal(isVideoCandidate({ name: "a.png", type: "image/png" }), false);
  assert.equal(isVideoCandidate({ name: "a.mp3", type: "audio/mpeg" }), false);
  assert.equal(isVideoCandidate({ name: "a.pdf", type: "application/pdf" }), false);
});

test("formatVideoDuration renders m:ss and drops the fraction", () => {
  assert.equal(formatVideoDuration(0), "0:00");
  assert.equal(formatVideoDuration(13.9), "0:13");
  assert.equal(formatVideoDuration(59.99), "0:59");
  assert.equal(formatVideoDuration(65), "1:05");
  assert.equal(formatVideoDuration(600), "10:00");
});

test("formatVideoDuration returns null without a usable duration", () => {
  assert.equal(formatVideoDuration(undefined), null);
  assert.equal(formatVideoDuration(Number.NaN), null);
  assert.equal(formatVideoDuration(Number.POSITIVE_INFINITY), null);
  assert.equal(formatVideoDuration(-1), null);
});
