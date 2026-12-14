import assert from "node:assert/strict";
import test from "node:test";

import { pickVideoSize } from "./video-size.ts";

const SIZES = [
  { title: "480p (~16:9)", width: 832, height: 480 },
  { title: "480p (~9:16)", width: 480, height: 832 },
  { title: "720p (16:9)", width: 1280, height: 720 },
  { title: "720p (9:16)", width: 720, height: 1280 },
  { title: "1080p (16:9)", width: 1920, height: 1080 },
  { title: "1080p (9:16)", width: 1080, height: 1920 },
  { title: "1080p (1:1)", width: 1440, height: 1440 },
];

test("pickVideoSize honours the aspect ratio inside the chosen resolution", () => {
  assert.deepEqual(pickVideoSize(SIZES, "720p", "9:16"), [720, 1280]);
  assert.deepEqual(pickVideoSize(SIZES, "1080p", "16:9"), [1920, 1080]);
  assert.deepEqual(pickVideoSize(SIZES, "480p", "9:16"), [480, 832]);
  assert.deepEqual(pickVideoSize(SIZES, "1080p", "1:1"), [1440, 1440]);
});

test("pickVideoSize does not mix 480p with 1080p", () => {
  assert.equal(pickVideoSize(SIZES, "480p", "16:9")?.[0], 832);
});

test("pickVideoSize returns null when no size belongs to the resolution", () => {
  assert.equal(pickVideoSize(SIZES, "2160p", "16:9"), null);
  assert.equal(pickVideoSize([], "720p", "16:9"), null);
  assert.equal(pickVideoSize(SIZES, "", "16:9"), null);
});
