import assert from "node:assert/strict";
import test from "node:test";

import {
  describeAudioAttachments,
  detectConvention,
  extractHandles,
  mediaBodyLabel,
  rewritePrompt,
  type ElementRef,
} from "./prompt-refs.ts";

const kratt: ElementRef = {
  handle: "Chris-Kratt",
  kind: "personagem",
  imageCount: 3,
  firstIndex: 1,
};

test("detectConvention: each of the four outputs", () => {
  assert.equal(detectConvention("Use <<<image_1>>> to reference"), "angle");
  assert.equal(detectConvention("Use @Image1 to reference"), "atImage");
  assert.equal(detectConvention("Use `Image 1` to reference"), "imageSpace");
  assert.equal(detectConvention("Just write the prompt"), "natural");
});

test("detectConvention: empty, null and undefined fall back to natural", () => {
  assert.equal(detectConvention(""), "natural");
  assert.equal(detectConvention(null), "natural");
  assert.equal(detectConvention(undefined), "natural");
});

test("detectConvention: the first matching rule wins", () => {
  assert.equal(
    detectConvention("`Image 1` and @Image1 and <<<image_1>>>"),
    "angle",
  );
  assert.equal(detectConvention("`Image 1` and @Image1"), "atImage");
});

test("extractHandles: distinct handles in order of first appearance", () => {
  assert.deepEqual(
    extractHandles("@Chris-Kratt e depois @Chris-Kratt e @Outra"),
    ["Chris-Kratt", "Outra"],
  );
});

test("extractHandles: e-mail addresses do not match", () => {
  assert.deepEqual(extractHandles("mande para a@b.com"), []);
});

test("extractHandles: sentence punctuation is dropped, a trailing hyphen or underscore is part of the handle", () => {
  assert.deepEqual(extractHandles("@Chris-Kratt."), ["Chris-Kratt"]);
  assert.deepEqual(extractHandles("@abc-"), ["abc-"]);
  assert.deepEqual(extractHandles("@Bob_ walks"), ["Bob_"]);
});

test("extractHandles: a handle glued to a word does not match", () => {
  assert.deepEqual(extractHandles("mail@Chris-Kratt"), []);
});

test("rewritePrompt: natural convention with three images matches the exact example", () => {
  const result = rewritePrompt({
    prompt: "@Chris-Kratt gere esse personagem numa savana.",
    convention: "natural",
    elements: [kratt],
  });

  assert.equal(
    result,
    [
      "Reference images: image 1 and image 2 and image 3 = Chris-Kratt (character).",
      "",
      "Chris-Kratt (reference image 1 and reference image 2 and reference image 3) gere esse personagem numa savana.",
    ].join("\n"),
  );
});

test("rewritePrompt: natural convention with a single image", () => {
  const result = rewritePrompt({
    prompt: "@Chris-Kratt gere esse personagem numa savana.",
    convention: "natural",
    elements: [{ handle: "Chris-Kratt", kind: "personagem", imageCount: 1, firstIndex: 1 }],
  });

  assert.equal(
    result,
    [
      "Reference images: image 1 = Chris-Kratt (character).",
      "",
      "Chris-Kratt (reference image 1) gere esse personagem numa savana.",
    ].join("\n"),
  );
});

test("rewritePrompt: natural convention with two elements", () => {
  const result = rewritePrompt({
    prompt: "@A com @B no fundo.",
    convention: "natural",
    elements: [
      { handle: "A", kind: "personagem", imageCount: 2, firstIndex: 1 },
      { handle: "B", kind: "local", imageCount: 1, firstIndex: 3 },
    ],
  });

  assert.equal(
    result,
    [
      "Reference images: image 1 and image 2 = A (character) ; image 3 = B (location).",
      "",
      "A (reference image 1 and reference image 2) com B (reference image 3) no fundo.",
    ].join("\n"),
  );
});

test("rewritePrompt: natural convention with an object kind", () => {
  const result = rewritePrompt({
    prompt: "@Chave no bolso.",
    convention: "natural",
    elements: [
      { handle: "Chave", kind: "adereco", imageCount: 1, firstIndex: 1 },
    ],
  });

  assert.equal(
    result,
    [
      "Reference images: image 1 = Chave (object).",
      "",
      "Chave (reference image 1) no bolso.",
    ].join("\n"),
  );
});

test("rewritePrompt: atImage convention has no caption and joins labels with commas", () => {
  const result = rewritePrompt({
    prompt: "@Chris-Kratt gere esse personagem numa savana.",
    convention: "atImage",
    elements: [kratt],
  });

  assert.equal(
    result,
    "Chris-Kratt (@Image1, @Image2, @Image3) gere esse personagem numa savana.",
  );
});

test("rewritePrompt: imageSpace convention", () => {
  const result = rewritePrompt({
    prompt: "@Chris-Kratt gere esse personagem numa savana.",
    convention: "imageSpace",
    elements: [kratt],
  });

  assert.equal(
    result,
    "Chris-Kratt (Image 1, Image 2, Image 3) gere esse personagem numa savana.",
  );
});

test("rewritePrompt: angle convention", () => {
  const result = rewritePrompt({
    prompt: "@Chris-Kratt gere esse personagem numa savana.",
    convention: "angle",
    elements: [kratt],
  });

  assert.equal(
    result,
    "Chris-Kratt (<<<image_1>>>, <<<image_2>>>, <<<image_3>>>) gere esse personagem numa savana.",
  );
});

test("rewritePrompt: a handle repeated in the prompt is replaced everywhere", () => {
  const result = rewritePrompt({
    prompt: "@Chris-Kratt e de novo @Chris-Kratt.",
    convention: "natural",
    elements: [{ handle: "Chris-Kratt", kind: "personagem", imageCount: 1, firstIndex: 1 }],
  });

  assert.equal(
    result,
    [
      "Reference images: image 1 = Chris-Kratt (character).",
      "",
      "Chris-Kratt (reference image 1) e de novo Chris-Kratt (reference image 1).",
    ].join("\n"),
  );
});

test("rewritePrompt: a handle with a trailing dot is still replaced", () => {
  const result = rewritePrompt({
    prompt: "um @Chris-Kratt.",
    convention: "atImage",
    elements: [{ handle: "Chris-Kratt", kind: "personagem", imageCount: 1, firstIndex: 1 }],
  });

  assert.equal(result, "um Chris-Kratt (@Image1).");
});

test("rewritePrompt: a common prefix handle does not match inside a longer handle", () => {
  const result = rewritePrompt({
    prompt: "@Chris-Kratt e @Chris.",
    convention: "atImage",
    elements: [
      { handle: "Chris-Kratt", kind: "personagem", imageCount: 1, firstIndex: 1 },
      { handle: "Chris", kind: "personagem", imageCount: 1, firstIndex: 2 },
    ],
  });

  assert.equal(
    result,
    "Chris-Kratt (@Image1) e Chris (@Image2).",
  );
});

test("rewritePrompt: an element that is not in the prompt still appears in the caption", () => {
  const result = rewritePrompt({
    prompt: "@Chris-Kratt na savana.",
    convention: "natural",
    elements: [
      kratt,
      { handle: "Ausente", kind: "local", imageCount: 1, firstIndex: 4 },
    ],
  });

  assert.equal(
    result,
    [
      "Reference images: image 1 and image 2 and image 3 = Chris-Kratt (character) ; image 4 = Ausente (location).",
      "",
      "Chris-Kratt (reference image 1 and reference image 2 and reference image 3) na savana.",
    ].join("\n"),
  );
});

test("rewritePrompt: a handle without a matching element stays as is", () => {
  const result = rewritePrompt({
    prompt: "@Chris-Kratt e @Desconhecido.",
    convention: "natural",
    elements: [kratt],
  });

  assert.equal(
    result,
    [
      "Reference images: image 1 and image 2 and image 3 = Chris-Kratt (character).",
      "",
      "Chris-Kratt (reference image 1 and reference image 2 and reference image 3) e @Desconhecido.",
    ].join("\n"),
  );
});

test("rewritePrompt: without elements the prompt is returned untouched", () => {
  const prompt = "@Chris-Kratt gere esse personagem numa savana.";

  assert.equal(
    rewritePrompt({ prompt, convention: "natural", elements: [] }),
    prompt,
  );
});

test("rewritePrompt: an e-mail address is not treated as a handle", () => {
  const result = rewritePrompt({
    prompt: "mande para a@b.com",
    convention: "atImage",
    elements: [{ handle: "b", kind: "personagem", imageCount: 1, firstIndex: 1 }],
  });

  assert.equal(result, "mande para a@b.com");
});

import { describeAttachments } from "./prompt-refs.ts";

test("describeAttachments labels the extra images after the element ones", () => {
  assert.equal(
    describeAttachments("natural", 3, 2),
    "\n\nAdditional reference images: image 3 and image 4.",
  );
  assert.equal(
    describeAttachments("atImage", 1, 1),
    "\n\nAdditional reference images: @Image1.",
  );
  assert.equal(describeAttachments("natural", 1, 0), "");
});

import { describeVideoAttachments } from "./prompt-refs.ts";

test("describeVideoAttachments numbers the clips from one", () => {
  assert.equal(
    describeVideoAttachments(2),
    "\n\nReference videos: Video 1 and Video 2.",
  );
  assert.equal(describeVideoAttachments(0), "");
});

test("describeAudioAttachments numbers the clips from one, with no @ label", () => {
  assert.equal(
    describeAudioAttachments(2),
    "\n\nReference audio: Audio 1 and Audio 2.",
  );
  assert.equal(
    describeAudioAttachments(1),
    "\n\nReference audio: Audio 1.",
  );
  assert.equal(describeAudioAttachments(0), "");
  // The sentence must not create a handle that extractHandles would look up as an element.
  assert.deepEqual(extractHandles(describeAudioAttachments(3)), []);
});

test("mediaBodyLabel: an image tag takes the convention's label, numbered after the element images", () => {
  const image = { kind: "image" as const, index: 1 };
  assert.equal(mediaBodyLabel(image, "natural", 0), "reference image 1");
  assert.equal(mediaBodyLabel(image, "natural", 2), "reference image 3");
  assert.equal(mediaBodyLabel({ kind: "image", index: 2 }, "atImage", 1), "@Image3");
  assert.equal(mediaBodyLabel({ kind: "image", index: 2 }, "imageSpace", 1), "Image 3");
  assert.equal(mediaBodyLabel({ kind: "image", index: 2 }, "angle", 1), "<<<image_3>>>");
});

test("mediaBodyLabel: a video and an audio tag take the words of their sentences", () => {
  assert.equal(mediaBodyLabel({ kind: "video", index: 2 }, "atImage", 5), "Video 2");
  assert.equal(mediaBodyLabel({ kind: "audio", index: 1 }, "natural", 5), "Audio 1");
});
