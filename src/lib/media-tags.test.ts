import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyHandles,
  mediaCandidates,
  mediaTagNumbering,
  parseMediaHandle,
  remapMediaTags,
  translateMediaTags,
  type MediaItem,
} from "./media-tags.ts";

const NONE = { image: 0, video: 0, audio: 0 };
const noElements = new Set<string>();
const notElement = () => false;

test("parseMediaHandle reads the kind and the number of a tag", () => {
  assert.deepEqual(parseMediaHandle("image1"), { kind: "image", index: 1 });
  assert.deepEqual(parseMediaHandle("video12"), { kind: "video", index: 12 });
  assert.deepEqual(parseMediaHandle("audio3"), { kind: "audio", index: 3 });
});

test("parseMediaHandle refuses zero, leading zeros, suffixes and other names", () => {
  assert.equal(parseMediaHandle("image0"), null);
  assert.equal(parseMediaHandle("image01"), null);
  assert.equal(parseMediaHandle("image1a"), null);
  assert.equal(parseMediaHandle("images1"), null);
  assert.equal(parseMediaHandle("Image1"), null);
  assert.equal(parseMediaHandle("bob"), null);
});

test("a media candidate is a tag whose number is within the attachments of its kind", () => {
  const counts = { image: 2, video: 1, audio: 0 };
  assert.deepEqual(
    mediaCandidates(["image1", "image2", "image3", "video1", "video2", "audio1", "bob"], counts),
    ["image1", "image2", "video1"],
  );
});

test("classifyHandles: a real element with the same handle takes the name", () => {
  const counts = { image: 2, video: 0, audio: 0 };
  const split = classifyHandles(["image1", "bob", "image2"], counts, new Set(["image2"]));
  assert.deepEqual(split, { elements: ["bob", "image2"], media: ["image1"] });
});

test("classifyHandles: a tag past the attachments is an element handle, as before", () => {
  const split = classifyHandles(["image3", "bob"], { image: 2, video: 0, audio: 0 }, noElements);
  assert.deepEqual(split, { elements: ["image3", "bob"], media: [] });
});

test("classifyHandles: with no attachments every handle is an element handle", () => {
  const split = classifyHandles(["image1", "video1", "audio1"], NONE, noElements);
  assert.deepEqual(split, { elements: ["image1", "video1", "audio1"], media: [] });
});

test("numbering: images follow the attachment order and start from 1", () => {
  const items: MediaItem[] = [
    { id: "a", kind: "image" },
    { id: "b", kind: "image", genId: "gen-1" },
    { id: "c", kind: "image" },
  ];
  const tags = mediaTagNumbering(items);
  assert.equal(tags.get("a"), "image1");
  assert.equal(tags.get("b"), "image2");
  assert.equal(tags.get("c"), "image3");
});

test("numbering: videos list the generated ones first, then the uploaded ones, as the request does", () => {
  const items: MediaItem[] = [
    { id: "upload-1", kind: "video", videoFile: new Blob() },
    { id: "gen-1", kind: "video", genId: "11111111-1111-4111-8111-111111111111" },
    { id: "upload-2", kind: "video", videoFile: new Blob() },
    { id: "gen-2", kind: "video", genId: "22222222-2222-4222-8222-222222222222" },
  ];
  const tags = mediaTagNumbering(items);
  assert.equal(tags.get("gen-1"), "video1");
  assert.equal(tags.get("gen-2"), "video2");
  assert.equal(tags.get("upload-1"), "video3");
  assert.equal(tags.get("upload-2"), "video4");
});

test("numbering: a video that reaches the server neither way gets no tag and no number", () => {
  const items: MediaItem[] = [
    { id: "lost", kind: "video" },
    { id: "upload", kind: "video", videoFile: new Blob() },
  ];
  const tags = mediaTagNumbering(items);
  assert.equal(tags.has("lost"), false);
  assert.equal(tags.get("upload"), "video1");
});

test("numbering: each kind counts on its own, audio in attachment order", () => {
  const items: MediaItem[] = [
    { id: "audio-a", kind: "audio" },
    { id: "image-a", kind: "image" },
    { id: "audio-b", kind: "audio" },
  ];
  const tags = mediaTagNumbering(items);
  assert.equal(tags.get("image-a"), "image1");
  assert.equal(tags.get("audio-a"), "audio1");
  assert.equal(tags.get("audio-b"), "audio2");
});

test("numbering: an attachment past the limit of its kind gets no tag", () => {
  const items: MediaItem[] = [
    { id: "i1", kind: "image" },
    { id: "i2", kind: "image" },
    { id: "i3", kind: "image" },
  ];
  const tags = mediaTagNumbering(items, { image: 2, video: 0, audio: 0 });
  assert.deepEqual([...tags.keys()], ["i1", "i2"]);
});

test("numbering: a kind the model does not take (limit 0) gets no tags", () => {
  const items: MediaItem[] = [{ id: "a1", kind: "audio" }];
  assert.equal(mediaTagNumbering(items, { image: 0, video: 0, audio: 0 }).size, 0);
});

test("remap: removing an image deletes its tag with the space after it and renumbers the later ones", () => {
  const before = new Map([["a", "image1"], ["b", "image2"], ["c", "image3"]]);
  const after = new Map([["a", "image1"], ["c", "image2"]]);
  const text = "@image1 e @image2 e @image3.";
  assert.equal(remapMediaTags(text, before, after, notElement), "@image1 e e @image2.");
});

test("remap: renumbering is single-pass, so a rename does not chain into the next one", () => {
  // b moves from image2 to image1, a (image1) leaves: the old image2 must not become image0 or go away.
  const before = new Map([["a", "image1"], ["b", "image2"]]);
  const after = new Map([["b", "image1"]]);
  assert.equal(remapMediaTags("@image2 com @image1", before, after, notElement), "@image1 com ");
});

test("remap: a video that moves behind a generated one follows its attachment", () => {
  const before = new Map([["upload", "video1"]]);
  const after = new Map([["gen", "video1"], ["upload", "video2"]]);
  assert.equal(remapMediaTags("veja @video1", before, after, notElement), "veja @video2");
});

test("remap: an element named like a tag keeps its handle", () => {
  const before = new Map([["a", "image1"], ["b", "image2"]]);
  const after = new Map([["b", "image1"]]);
  const isElement = (handle: string) => handle === "image1";
  assert.equal(remapMediaTags("@image1 @image2", before, after, isElement), "@image1 @image1");
});

test("remap: a number no attachment holds, and text without tags, are left alone", () => {
  const before = new Map([["a", "image1"], ["b", "image2"]]);
  const after = new Map([["b", "image1"]]);
  assert.equal(remapMediaTags("@image5 e a imagem", before, after, notElement), "@image5 e a imagem");
});

test("remap: nothing moves when the numbering is the same", () => {
  const same = new Map([["a", "image1"]]);
  assert.equal(remapMediaTags("@image1 x", same, same, notElement), "@image1 x");
});

test("translate: only the tags of this request are replaced, with the label they get", () => {
  const media = new Set(["image1", "video1"]);
  const out = translateMediaTags("@image1 e @image2 e @video1 e @audio1", media, (tag) =>
    `[${tag.kind}:${tag.index}]`,
  );
  assert.equal(out, "[image:1] e @image2 e [video:1] e @audio1");
});

test("translate: a tag glued to a word or followed by a handle character is not a tag", () => {
  const media = new Set(["image1"]);
  const text = "x@image1 @image1-b @image1a mail@image1.com @image1";
  assert.equal(
    translateMediaTags(text, media, () => "L"),
    "x@image1 @image1-b @image1a mail@image1.com L",
  );
});
