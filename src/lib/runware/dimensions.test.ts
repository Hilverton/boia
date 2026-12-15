import assert from "node:assert/strict";
import test from "node:test";

import type { ModelSizeOption } from "@/types";

import {
  nearestAspectRatio,
  reachableAspectRatios,
  pickDimensions,
} from "./dimensions.ts";

const size = (title: string, width: number, height: number): ModelSizeOption => ({
  title,
  width,
  height,
});

test("reachableAspectRatios: an empty size list means no restriction", () => {
  assert.equal(reachableAspectRatios([]), null);
});

test("reachableAspectRatios: a single size exposes only its closest canonical ratio", () => {
  assert.deepEqual(reachableAspectRatios([size("1080p (16:9)", 1920, 1080)]), [
    { aspectRatio: "16:9", titles: ["1080p (16:9)"] },
  ]);
});

test("reachableAspectRatios: two sizes on the same ratio share one entry", () => {
  assert.deepEqual(
    reachableAspectRatios([
      size("720p (1:1)", 1024, 1024),
      size("Square", 512, 512),
      size("Retrato", 928, 1152),
    ]),
    [
      { aspectRatio: "1:1", titles: ["720p (1:1)", "Square"] },
      { aspectRatio: "4:5", titles: ["Retrato"] },
    ],
  );
});

test("reachableAspectRatios: invalid sizes are ignored", () => {
  const invalid = [
    size("zero width", 0, 1024),
    size("negative height", 1024, -1024),
    size("missing", Number.NaN, 1024),
  ];
  assert.equal(reachableAspectRatios(invalid), null);
  assert.deepEqual(reachableAspectRatios([...invalid, size("wide", 1376, 768)]), [
    { aspectRatio: "16:9", titles: ["wide"] },
  ]);
});

test("reachableAspectRatios: ratios with no published size are not offered", () => {
  const offered = reachableAspectRatios([size("vertical", 768, 1376)]);
  assert.deepEqual(offered, [{ aspectRatio: "9:16", titles: ["vertical"] }]);
  assert.equal(pickDimensions([size("vertical", 768, 1376)], "21:9", "1K")[0], 768);
});

test("nearestAspectRatio: falls back to the nearest offered ratio", () => {
  const offered = reachableAspectRatios([
    size("square", 1024, 1024),
    size("portrait", 768, 1376),
  ])!.map((entry) => entry.aspectRatio);

  assert.equal(nearestAspectRatio("21:9", offered), "1:1");
  assert.equal(nearestAspectRatio("1:1", offered), "1:1");
  assert.equal(nearestAspectRatio("16:9", []), "16:9");
});

test("reachableAspectRatios: a ratio is dropped when the server would pick another group's size", () => {
  const sizes = [size("X", 2070, 1024), size("Y", 1663, 1024)];
  const offered = reachableAspectRatios(sizes);

  assert.deepEqual(offered, [{ aspectRatio: "3:2", titles: ["Y"] }]);
  assert.deepEqual(pickDimensions(sizes, "16:9", "1K"), [1663, 1024]);
});
