import assert from "node:assert/strict";
import test from "node:test";

import { normalizeModes, parseRequestSpec } from "./request-spec.ts";

// Reduced fixtures copied from the public schema.json of each model.

const openaiGptImage25Flare = {
  properties: {
    inputs: {
      properties: {
        referenceImages: { type: "array", minItems: 1, maxItems: 16 },
        maskImage: { type: "string" },
      },
    },
    settings: {
      properties: {
        quality: {
          enum: ["auto", "max", "xhigh", "high", "medium", "low"],
        },
      },
    },
    deliveryMethod: { enum: ["sync", "async"], default: "sync" },
    outputFormat: { enum: ["JPG", "PNG", "WEBP"] },
  },
};

const bflFlux2Pro = {
  properties: {
    inputs: {
      properties: {
        referenceImages: { type: "array", minItems: 1, maxItems: 9 },
      },
    },
    providerSettings: {
      properties: {
        bfl: { type: "object" },
      },
    },
  },
};

const modelWithoutInputs = {
  properties: {
    positivePrompt: { type: "string", description: "The image to generate." },
  },
};

test("openai-gpt-image-2-5-flare: inputs, settings, delivery and output format", () => {
  const spec = parseRequestSpec(openaiGptImage25Flare);

  assert.deepEqual(spec.inputs, {
    referenceImages: { type: "array", minItems: 1, maxItems: 16 },
    maskImage: { type: "string" },
  });
  assert.deepEqual(spec.settings, ["quality"]);
  assert.deepEqual(spec.settingsQuality, [
    "auto",
    "max",
    "xhigh",
    "high",
    "medium",
    "low",
  ]);
  assert.deepEqual(spec.providerSettings, []);
  assert.deepEqual(spec.resolutions, []);
  assert.deepEqual(spec.outputFormats, ["JPG", "PNG", "WEBP"]);
  assert.deepEqual(spec.deliveryMethods, ["sync", "async"]);
  assert.equal(spec.defaultDelivery, "sync");
  assert.equal(spec.promptDescription, null);
});

test("bfl-flux-2-pro: providerSettings names and no settings", () => {
  const spec = parseRequestSpec(bflFlux2Pro);

  assert.deepEqual(spec.inputs, {
    referenceImages: { type: "array", minItems: 1, maxItems: 9 },
  });
  assert.deepEqual(spec.settings, []);
  assert.equal(spec.settingsQuality, null);
  assert.deepEqual(spec.providerSettings, ["bfl"]);
  assert.deepEqual(spec.resolutions, []);
  assert.deepEqual(spec.outputFormats, []);
  assert.deepEqual(spec.deliveryMethods, []);
  assert.equal(spec.defaultDelivery, null);
  assert.equal(spec.promptDescription, null);
});

test("model without inputs: empty inputs and prompt description", () => {
  const spec = parseRequestSpec(modelWithoutInputs);

  assert.deepEqual(spec.inputs, {});
  assert.deepEqual(spec.settings, []);
  assert.equal(spec.settingsQuality, null);
  assert.deepEqual(spec.providerSettings, []);
  assert.deepEqual(spec.resolutions, []);
  assert.deepEqual(spec.outputFormats, []);
  assert.deepEqual(spec.deliveryMethods, []);
  assert.equal(spec.defaultDelivery, null);
  assert.equal(spec.promptDescription, "The image to generate.");
});

test("missing item: empty spec", () => {
  const expected = {
    inputs: {},
    settings: [],
    settingsQuality: null,
    providerSettings: [],
    resolutions: [],
    outputFormats: [],
    deliveryMethods: [],
    defaultDelivery: null,
    promptDescription: null,
  };

  assert.deepEqual(parseRequestSpec(undefined), expected);
  assert.deepEqual(parseRequestSpec(null), expected);
});

test("input without maxItems keeps minItems only", () => {
  const spec = parseRequestSpec({
    properties: {
      inputs: {
        properties: {
          referenceImages: { type: "array", minItems: 1 },
          maskImage: { type: "string" },
        },
      },
    },
  });

  assert.deepEqual(spec.inputs, {
    referenceImages: { type: "array", minItems: 1 },
    maskImage: { type: "string" },
  });
  assert.equal("maxItems" in spec.inputs.referenceImages, false);
});

test("input without item bounds has no minItems or maxItems", () => {
  const spec = parseRequestSpec({
    properties: {
      inputs: {
        properties: {
          maskImage: { type: "string" },
        },
      },
    },
  });

  assert.deepEqual(spec.inputs, { maskImage: { type: "string" } });
});

test("input with a non-array type is typed as string", () => {
  const spec = parseRequestSpec({
    properties: {
      inputs: {
        properties: {
          seedImage: { type: "object" },
          maskImage: { type: "string" },
        },
      },
    },
  });

  assert.deepEqual(spec.inputs, {
    seedImage: { type: "string" },
    maskImage: { type: "string" },
  });
});

test("settings without quality keeps settingsQuality null", () => {
  const spec = parseRequestSpec({
    properties: {
      settings: { properties: { cfgScale: { type: "number" } } },
    },
  });

  assert.deepEqual(spec.settings, ["cfgScale"]);
  assert.equal(spec.settingsQuality, null);
});

test("quality without enum yields an empty list, not null", () => {
  const spec = parseRequestSpec({
    properties: {
      settings: { properties: { quality: { type: "string" } } },
    },
  });

  assert.deepEqual(spec.settings, ["quality"]);
  assert.deepEqual(spec.settingsQuality, []);
});

test("resolution and deliveryMethod defaults are read", () => {
  const spec = parseRequestSpec({
    properties: {
      resolution: { enum: ["512x512", "1024x1024"] },
      deliveryMethod: { enum: ["async"], default: "async" },
    },
  });

  assert.deepEqual(spec.resolutions, ["512x512", "1024x1024"]);
  assert.deepEqual(spec.deliveryMethods, ["async"]);
  assert.equal(spec.defaultDelivery, "async");
});

test("deliveryMethod without default yields null", () => {
  const spec = parseRequestSpec({
    properties: {
      deliveryMethod: { enum: ["sync", "async"] },
    },
  });

  assert.deepEqual(spec.deliveryMethods, ["sync", "async"]);
  assert.equal(spec.defaultDelivery, null);
});

test("normalizeModes: a single object becomes a one-item array", () => {
  const mode = { id: "image", inputs: ["image"] };

  assert.deepEqual(normalizeModes(mode), [mode]);
});

test("normalizeModes: an array is kept as is", () => {
  const modes = [
    { id: "image", inputs: ["image"] },
    { id: "text", inputs: [] },
  ];

  assert.deepEqual(normalizeModes(modes), modes);
});

test("normalizeModes: anything else becomes an empty array", () => {
  assert.deepEqual(normalizeModes(undefined), []);
  assert.deepEqual(normalizeModes(null), []);
  assert.deepEqual(normalizeModes("image"), []);
  assert.deepEqual(normalizeModes(42), []);
  assert.deepEqual(normalizeModes(true), []);
});
