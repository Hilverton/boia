import assert from "node:assert/strict";
import test from "node:test";

import { activityFlags, isActivityPatch, parseActivityPatch } from "./activity.ts";

test("activityFlags: a null timestamp means not downloaded and not viewed", () => {
  assert.deepEqual(activityFlags({ downloaded_at: null, viewed_at: null }), {
    isDownloaded: false,
    isViewed: false,
  });
});

test("activityFlags: each timestamp sets only its own flag", () => {
  const at = "2026-12-16T10:00:00.000Z";
  assert.deepEqual(activityFlags({ downloaded_at: at, viewed_at: null }), {
    isDownloaded: true,
    isViewed: false,
  });
  assert.deepEqual(activityFlags({ downloaded_at: null, viewed_at: at }), {
    isDownloaded: false,
    isViewed: true,
  });
});

test("activityFlags: a select that leaves the columns out reads as not done", () => {
  assert.deepEqual(activityFlags({}), { isDownloaded: false, isViewed: false });
});

test("isActivityPatch: a body naming downloaded or viewed is an activity patch, valid or not", () => {
  for (const body of [
    { downloaded: true },
    { viewed: true },
    { viewed: false },
    { downloaded: null },
    { downloaded: true, isFavorite: true },
  ]) {
    assert.equal(isActivityPatch(body), true, JSON.stringify(body));
  }
});

test("isActivityPatch: favorite, cancel, empty and non-object bodies are not activity patches", () => {
  for (const body of [{ isFavorite: true }, { cancel: true }, {}, null, [], "viewed", 1]) {
    assert.equal(isActivityPatch(body), false, JSON.stringify(body));
  }
});

test("parseActivityPatch: accepts true for either flag or both", () => {
  assert.deepEqual(parseActivityPatch({ downloaded: true }), { downloaded: true });
  assert.deepEqual(parseActivityPatch({ viewed: true }), { viewed: true });
  assert.deepEqual(parseActivityPatch({ downloaded: true, viewed: true }), {
    downloaded: true,
    viewed: true,
  });
});

test("parseActivityPatch: any value other than the literal true is refused", () => {
  for (const body of [
    { downloaded: false },
    { viewed: false },
    { viewed: "true" },
    { viewed: 1 },
    { downloaded: null },
    { downloaded: [true] },
    { viewed: {} },
    { downloaded: false, viewed: true },
    { downloaded: true, viewed: false },
  ]) {
    assert.equal(parseActivityPatch(body), null, JSON.stringify(body));
  }
});

test("parseActivityPatch: an extra key is refused, so a favorite cannot ride along", () => {
  for (const body of [
    { downloaded: true, isFavorite: true },
    { viewed: true, cancel: true },
    { viewed: false, isFavorite: true },
    { viewed: true, viewed_at: "2026-12-16T10:00:00.000Z" },
  ]) {
    assert.equal(parseActivityPatch(body), null, JSON.stringify(body));
  }
});

test("parseActivityPatch: an empty patch and a prototype key are refused", () => {
  assert.equal(parseActivityPatch({}), null);
  assert.equal(parseActivityPatch(null), null);
  const hostile = JSON.parse('{"viewed":true,"__proto__":{"downloaded":true}}');
  assert.equal(parseActivityPatch(hostile), null);
});
