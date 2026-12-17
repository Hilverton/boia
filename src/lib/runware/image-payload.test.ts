import assert from "node:assert/strict";
import test from "node:test";

import type { ModelRequestSpec } from "@/types";

import { buildImageTask, type ImageTaskInput } from "./image-payload.ts";

function spec(overrides: Partial<ModelRequestSpec> = {}): ModelRequestSpec {
  return {
    inputs: {},
    settings: [],
    settingsQuality: null,
    providerSettings: [],
    resolutions: [],
    outputFormats: [],
    deliveryMethods: [],
    defaultDelivery: null,
    promptDescription: null,
    ...overrides,
  };
}

function input(overrides: Partial<ImageTaskInput> = {}): ImageTaskInput {
  return {
    air: "bfl:flux@2",
    taskUUID: "task-1",
    positivePrompt: "uma savana",
    width: 1024,
    height: 1024,
    count: 1,
    spec: spec(),
    referenceUrls: [],
    ...overrides,
  };
}

test("buildImageTask: text only has exactly the current base keys", () => {
  const result = buildImageTask(input());

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(Object.keys(result.task).sort(), [
    "height",
    "includeCost",
    "includeUsage",
    "model",
    "numberResults",
    "outputType",
    "positivePrompt",
    "taskType",
    "taskUUID",
    "width",
  ]);
  assert.deepEqual(result.task, {
    taskType: "imageInference",
    taskUUID: "task-1",
    model: "bfl:flux@2",
    positivePrompt: "uma savana",
    width: 1024,
    height: 1024,
    numberResults: 1,
    outputType: "URL",
    includeCost: true,
    includeUsage: true,
  });
  assert.equal("inputs" in result.task, false);
  assert.equal("settings" in result.task, false);
});

test("buildImageTask: three references become inputs.referenceImages", () => {
  const urls = [
    "https://signed.test/1.png",
    "https://signed.test/2.png",
    "https://signed.test/3.png",
  ];
  const result = buildImageTask(
    input({
      spec: spec({ inputs: { referenceImages: { type: "array", minItems: 1, maxItems: 9 } } }),
      referenceUrls: urls,
    }),
  );

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.task.inputs, { referenceImages: urls });
  assert.equal("settings" in result.task, false);
});

test("buildImageTask: a model without referenceImages rejects the references", () => {
  const result = buildImageTask(
    input({
      spec: spec(),
      referenceUrls: ["https://signed.test/1.png"],
    }),
  );

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "no-reference-input");
});

test("buildImageTask: fewer references than minItems is rejected", () => {
  const result = buildImageTask(
    input({
      spec: spec({ inputs: { referenceImages: { type: "array", minItems: 2 } } }),
      referenceUrls: ["https://signed.test/1.png"],
    }),
  );

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "reference-count");
});

test("buildImageTask: more references than maxItems is rejected", () => {
  const result = buildImageTask(
    input({
      spec: spec({ inputs: { referenceImages: { type: "array", maxItems: 2 } } }),
      referenceUrls: [
        "https://signed.test/1.png",
        "https://signed.test/2.png",
        "https://signed.test/3.png",
      ],
    }),
  );

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "reference-count");
});

test("buildImageTask: a valid modelQuality becomes settings.quality", () => {
  const result = buildImageTask(
    input({
      spec: spec({ settings: ["quality"], settingsQuality: ["auto", "high"] }),
      modelQuality: "high",
    }),
  );

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.task.settings, { quality: "high" });
  assert.equal("inputs" in result.task, false);
});

test("buildImageTask: a modelQuality outside the enum is rejected", () => {
  const result = buildImageTask(
    input({
      spec: spec({ settings: ["quality"], settingsQuality: ["auto", "high"] }),
      modelQuality: "ultra",
    }),
  );

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "invalid-quality");
});

test("buildImageTask: a modelQuality without settingsQuality is rejected", () => {
  const result = buildImageTask(
    input({
      spec: spec({ settingsQuality: null }),
      modelQuality: "high",
    }),
  );

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, "invalid-quality");
});

test("buildImageTask: a model with no quality enum accepts no modelQuality", () => {
  const result = buildImageTask(input());

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal("settings" in result.task, false);
});

test("buildImageTask: references and quality together stay in the task", () => {
  const result = buildImageTask(
    input({
      spec: spec({
        inputs: { referenceImages: { type: "array", minItems: 1, maxItems: 4 } },
        settings: ["quality"],
        settingsQuality: ["auto"],
      }),
      referenceUrls: ["https://signed.test/1.png"],
      modelQuality: "auto",
    }),
  );

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.task.inputs, {
    referenceImages: ["https://signed.test/1.png"],
  });
  assert.deepEqual(result.task.settings, { quality: "auto" });
});

test("buildImageTask: the base payload carries no deliveryMethod, outputFormat or outputQuality", () => {
  const result = buildImageTask(input());

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal("deliveryMethod" in result.task, false);
  assert.equal("outputFormat" in result.task, false);
  assert.equal("outputQuality" in result.task, false);
});

test("buildImageTask: negativePrompt is added to the task when passed", () => {
  const result = buildImageTask(input({ negativePrompt: "borrado, marca d'água" }));

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.task.negativePrompt, "borrado, marca d'água");
});

test("buildImageTask: negativePrompt is omitted when absent", () => {
  const result = buildImageTask(input());

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal("negativePrompt" in result.task, false);
});

test("buildImageTask: exactly maxItems references are accepted", () => {
  const result = buildImageTask(
    input({
      spec: spec({ inputs: { referenceImages: { type: "array", minItems: 1, maxItems: 2 } } }),
      referenceUrls: ["https://signed.test/1.png", "https://signed.test/2.png"],
    }),
  );

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.task.inputs, {
    referenceImages: ["https://signed.test/1.png", "https://signed.test/2.png"],
  });
});
