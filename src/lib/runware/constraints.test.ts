import assert from "node:assert/strict";
import test from "node:test";

import type { Constraint } from "@/types";

import { limitInputCount, validateInputImages } from "./constraints.ts";

// Real x-constraints fixtures, copied from the public schema.json of each model.

const qwenImage21Pro: Constraint[] = [
  {
    operation: "fileSize",
    parameters: ["inputs.referenceImages"],
    maximum: 10_485_760,
    scope: "each",
  },
  {
    operation: "width",
    parameters: ["inputs.referenceImages"],
    minimum: 128,
    scope: "each",
  },
  {
    operation: "height",
    parameters: ["inputs.referenceImages"],
    minimum: 128,
    scope: "each",
  },
];

const seedream50Pro: Constraint[] = [
  {
    operation: "area",
    parameters: ["inputs.referenceImages"],
    when: { in: { "settings.layerDecomposition": [true] } },
    minimum: 262_144,
    scope: "each",
  },
];

const seedream45: Constraint[] = [
  {
    operation: "ratio",
    parameters: ["inputs.referenceImages"],
    minimum: 0.0625,
    maximum: 16,
    scope: "each",
  },
];

const geminiNanoBanana3: Constraint[] = [
  {
    operation: "fileFormat",
    parameters: ["inputs.maskImage"],
    allowed: ["png"],
  },
];

test("qwen-image-2-1-pro: file size above the maximum", () => {
  const violations = validateInputImages(qwenImage21Pro, "referenceImages", [
    { bytes: 10_485_761, width: 512, height: 512 },
  ]);

  assert.equal(violations.length, 1);
  assert.equal(violations[0].operation, "fileSize");
  assert.equal(violations[0].index, 0);
  assert.equal(violations[0].bound, "maximum");
  assert.equal(violations[0].limit, 10_485_760);
  assert.equal(violations[0].actual, 10_485_761);
  assert.match(violations[0].message, /^Imagem 1: /);
});

test("qwen-image-2-1-pro: width and height below the minimum", () => {
  const violations = validateInputImages(qwenImage21Pro, "referenceImages", [
    { bytes: 1024, width: 100, height: 64 },
  ]);

  assert.equal(violations.length, 2);
  assert.equal(violations[0].operation, "width");
  assert.equal(violations[0].bound, "minimum");
  assert.equal(violations[0].limit, 128);
  assert.equal(violations[0].actual, 100);
  assert.equal(violations[1].operation, "height");
  assert.equal(violations[1].bound, "minimum");
  assert.equal(violations[1].limit, 128);
  assert.equal(violations[1].actual, 64);
});

test("qwen-image-2-1-pro: image exactly at the limits does not violate", () => {
  const violations = validateInputImages(qwenImage21Pro, "referenceImages", [
    { bytes: 10_485_760, width: 128, height: 128 },
  ]);

  assert.deepEqual(violations, []);
});

test("seedream-5-0-pro: area constraint applies when the context matches", () => {
  const violations = validateInputImages(
    seedream50Pro,
    "referenceImages",
    [{ width: 128, height: 128 }],
    { "settings.layerDecomposition": true },
  );

  assert.equal(violations.length, 1);
  assert.equal(violations[0].operation, "area");
  assert.equal(violations[0].bound, "minimum");
  assert.equal(violations[0].limit, 262_144);
  assert.equal(violations[0].actual, 16_384);
});

test("seedream-5-0-pro: area constraint is skipped when the context does not match", () => {
  const violations = validateInputImages(
    seedream50Pro,
    "referenceImages",
    [{ width: 8, height: 8 }],
    { "settings.layerDecomposition": false },
  );

  assert.deepEqual(violations, []);
});

test("seedream-5-0-pro: area constraint is skipped when the context is absent", () => {
  const violations = validateInputImages(seedream50Pro, "referenceImages", [
    { width: 8, height: 8 },
  ]);

  assert.deepEqual(violations, []);
});

test("seedream-4-5: ratio below the minimum", () => {
  const violations = validateInputImages(seedream45, "referenceImages", [
    { width: 32, height: 1024 },
  ]);

  assert.equal(violations.length, 1);
  assert.equal(violations[0].operation, "ratio");
  assert.equal(violations[0].bound, "minimum");
  assert.equal(violations[0].limit, 0.0625);
  assert.equal(violations[0].actual, 32 / 1024);
});

test("seedream-4-5: ratio above the maximum", () => {
  const violations = validateInputImages(seedream45, "referenceImages", [
    { width: 2048, height: 64 },
  ]);

  assert.equal(violations.length, 1);
  assert.equal(violations[0].operation, "ratio");
  assert.equal(violations[0].bound, "maximum");
  assert.equal(violations[0].limit, 16);
  assert.equal(violations[0].actual, 2048 / 64);
});

test("seedream-4-5: ratio exactly at the bounds does not violate", () => {
  const violations = validateInputImages(seedream45, "referenceImages", [
    { width: 1, height: 16 },
    { width: 16, height: 1 },
  ]);

  assert.deepEqual(violations, []);
});

test("gemini-nano-banana-3: fileFormat operation is ignored", () => {
  const violations = validateInputImages(
    geminiNanoBanana3,
    "maskImage",
    [{ bytes: 1024, width: 64, height: 64 }],
  );

  assert.deepEqual(violations, []);
});

test("an unsupported operation is ignored even when it carries bounds", () => {
  const constraints: Constraint[] = [
    {
      operation: "fileFormat",
      parameters: ["inputs.referenceImages"],
      minimum: 1,
      maximum: 10,
      scope: "each",
    },
    {
      operation: "duration",
      parameters: ["inputs.referenceImages"],
      maximum: 5,
      scope: "each",
    },
    {
      operation: "shortSide",
      parameters: ["inputs.referenceImages"],
      minimum: 100,
      scope: "each",
    },
  ];

  assert.deepEqual(
    validateInputImages(constraints, "referenceImages", [
      { bytes: 999_999, width: 1, height: 1 },
    ]),
    [],
  );
});

test("a missing fact skips the check for that image", () => {
  const violations = validateInputImages(qwenImage21Pro, "referenceImages", [
    { width: 512, height: 512 },
  ]);

  assert.deepEqual(violations, []);
});

test("a missing fact is not measured as zero", () => {
  const constraints: Constraint[] = [
    {
      operation: "fileSize",
      parameters: ["inputs.referenceImages"],
      minimum: 1024,
      scope: "each",
    },
    {
      operation: "width",
      parameters: ["inputs.referenceImages"],
      minimum: 128,
      scope: "each",
    },
    {
      operation: "height",
      parameters: ["inputs.referenceImages"],
      minimum: 128,
      scope: "each",
    },
  ];

  assert.deepEqual(
    validateInputImages(constraints, "referenceImages", [
      { width: 512, height: 512 },
    ]),
    [],
  );
  assert.deepEqual(
    validateInputImages(constraints, "referenceImages", [{ height: 512 }]),
    [],
  );
  assert.deepEqual(
    validateInputImages(constraints, "referenceImages", [{ width: 512 }]),
    [],
  );
  assert.deepEqual(
    validateInputImages(constraints, "referenceImages", [
      { bytes: 1024, width: 512, height: 512 },
    ]),
    [],
  );
  assert.equal(
    validateInputImages(constraints, "referenceImages", [
      { bytes: 512, width: 512, height: 512 },
    ]).length,
    1,
  );
  assert.equal(
    validateInputImages(constraints, "referenceImages", [
      { bytes: 1024, width: 64, height: 512 },
    ]).length,
    1,
  );
});

test("area and ratio are skipped when one of the two sides is missing", () => {
  const areaOnly: Constraint[] = [
    {
      operation: "area",
      parameters: ["inputs.referenceImages"],
      minimum: 100,
      scope: "each",
    },
  ];
  const ratioOnly: Constraint[] = [
    {
      operation: "ratio",
      parameters: ["inputs.referenceImages"],
      minimum: 0.5,
      scope: "each",
    },
  ];

  assert.deepEqual(
    validateInputImages(areaOnly, "referenceImages", [{ width: 10 }]),
    [],
  );
  assert.deepEqual(
    validateInputImages(areaOnly, "referenceImages", [{ height: 10 }]),
    [],
  );
  assert.deepEqual(
    validateInputImages(ratioOnly, "referenceImages", [{ width: 10 }]),
    [],
  );
  assert.deepEqual(
    validateInputImages(ratioOnly, "referenceImages", [{ height: 10 }]),
    [],
  );
});

test("ratio with a zero height is skipped", () => {
  const violations = validateInputImages(seedream45, "referenceImages", [
    { width: 100, height: 0 },
  ]);

  assert.deepEqual(violations, []);
});

test("an unknown scope is ignored", () => {
  const constraints: Constraint[] = [
    {
      operation: "width",
      parameters: ["inputs.referenceImages"],
      minimum: 128,
      scope: "total",
    },
  ];

  assert.deepEqual(
    validateInputImages(constraints, "referenceImages", [
      { width: 10, height: 10 },
    ]),
    [],
  );
});

test("a missing scope checks every image separately", () => {
  const constraints: Constraint[] = [
    {
      operation: "width",
      parameters: ["inputs.referenceImages"],
      minimum: 128,
    },
  ];

  const violations = validateInputImages(constraints, "referenceImages", [
    { width: 512, height: 512 },
    { width: 64, height: 512 },
  ]);

  assert.equal(violations.length, 1);
  assert.equal(violations[0].index, 1);
});

test("a when clause of unknown shape is ignored", () => {
  const constraints: Constraint[] = [
    {
      operation: "width",
      parameters: ["inputs.referenceImages"],
      minimum: 128,
      when: { absent: ["settings.layerDecomposition"] },
      scope: "each",
    },
  ];

  assert.deepEqual(
    validateInputImages(
      constraints,
      "referenceImages",
      [{ width: 10, height: 10 }],
      { "settings.layerDecomposition": true },
    ),
    [],
  );
});

test("a when clause whose shape is unknown is ignored even with bounds", () => {
  const constraints: Constraint[] = [
    {
      operation: "width",
      parameters: ["inputs.referenceImages"],
      minimum: 128,
      when: { absent: ["settings.layerDecomposition"] },
      scope: "each",
    },
    {
      operation: "height",
      parameters: ["inputs.referenceImages"],
      maximum: 512,
      when: { not: { "settings.mode": "edit" } },
      scope: "each",
    },
  ];

  assert.deepEqual(
    validateInputImages(
      constraints,
      "referenceImages",
      [{ width: 10, height: 4096 }],
      { "settings.layerDecomposition": true, "settings.mode": "edit" },
    ),
    [],
  );
});

test("a when clause that is not an object is ignored", () => {
  const constraints: Constraint[] = [
    {
      operation: "width",
      parameters: ["inputs.referenceImages"],
      minimum: 128,
      when: "settings.layerDecomposition" as unknown as Record<string, unknown>,
      scope: "each",
    },
    {
      operation: "height",
      parameters: ["inputs.referenceImages"],
      maximum: 512,
      when: null as unknown as Record<string, unknown>,
      scope: "each",
    },
  ];

  assert.deepEqual(
    validateInputImages(
      constraints,
      "referenceImages",
      [{ width: 10, height: 4096 }],
      { "settings.layerDecomposition": true },
    ),
    [],
  );
});

test("a when clause with present matches only when every path is defined", () => {
  const constraints: Constraint[] = [
    {
      operation: "width",
      parameters: ["inputs.referenceImages"],
      minimum: 128,
      when: { present: ["settings.seed"] },
      scope: "each",
    },
  ];

  assert.equal(
    validateInputImages(
      constraints,
      "referenceImages",
      [{ width: 10, height: 10 }],
      { "settings.seed": 42 },
    ).length,
    1,
  );
  assert.deepEqual(
    validateInputImages(
      constraints,
      "referenceImages",
      [{ width: 10, height: 10 }],
      { "settings.other": 42 },
    ),
    [],
  );
  assert.deepEqual(
    validateInputImages(constraints, "referenceImages", [{ width: 10 }]),
    [],
  );
});

test("a when clause with in matches on a strict comparison", () => {
  const constraints: Constraint[] = [
    {
      operation: "width",
      parameters: ["inputs.referenceImages"],
      minimum: 128,
      when: { in: { "settings.mode": ["edit", "mask"] } },
      scope: "each",
    },
  ];

  assert.equal(
    validateInputImages(
      constraints,
      "referenceImages",
      [{ width: 10, height: 10 }],
      { "settings.mode": "edit" },
    ).length,
    1,
  );
  assert.deepEqual(
    validateInputImages(
      constraints,
      "referenceImages",
      [{ width: 10, height: 10 }],
      { "settings.mode": "generate" },
    ),
    [],
  );
});

test("a when clause with in whose expected value is not a list is ignored", () => {
  const constraints: Constraint[] = [
    {
      operation: "width",
      parameters: ["inputs.referenceImages"],
      minimum: 128,
      when: { in: { "settings.mode": "edit" } },
      scope: "each",
    },
  ];

  assert.deepEqual(
    validateInputImages(
      constraints,
      "referenceImages",
      [{ width: 10, height: 10 }],
      { "settings.mode": "edit" },
    ),
    [],
  );
});

test("constraints of another input are ignored", () => {
  const violations = validateInputImages(qwenImage21Pro, "maskImage", [
    { bytes: 10_485_761, width: 10, height: 10 },
  ]);

  assert.deepEqual(violations, []);
});

test("two images: only the second violates, with a 1-based message", () => {
  const violations = validateInputImages(qwenImage21Pro, "referenceImages", [
    { bytes: 1024, width: 512, height: 512 },
    { bytes: 10_485_761, width: 100, height: 100 },
  ]);

  assert.equal(violations.length, 3);
  assert.deepEqual(
    violations.map((v) => v.index),
    [1, 1, 1],
  );
  assert.deepEqual(
    violations.map((v) => v.operation),
    ["fileSize", "width", "height"],
  );
  assert.match(violations[0].message, /^Imagem 2: /);
});

test("violations are ordered by image index, then by constraint order", () => {
  const constraints: Constraint[] = [
    {
      operation: "width",
      parameters: ["inputs.referenceImages"],
      minimum: 128,
      scope: "each",
    },
    {
      operation: "height",
      parameters: ["inputs.referenceImages"],
      minimum: 128,
      scope: "each",
    },
  ];

  const violations = validateInputImages(constraints, "referenceImages", [
    { width: 10, height: 10 },
    { width: 10, height: 10 },
  ]);

  assert.deepEqual(
    violations.map((v) => [v.index, v.operation]),
    [
      [0, "width"],
      [0, "height"],
      [1, "width"],
      [1, "height"],
    ],
  );
});

test("a constraint with both bounds reports the violated one", () => {
  const constraints: Constraint[] = [
    {
      operation: "ratio",
      parameters: ["inputs.referenceImages"],
      minimum: 0.0625,
      maximum: 16,
      scope: "each",
    },
  ];

  const tooSmall = validateInputImages(constraints, "referenceImages", [
    { width: 1, height: 1024 },
  ]);
  assert.equal(tooSmall.length, 1);
  assert.equal(tooSmall[0].bound, "minimum");

  const tooBig = validateInputImages(constraints, "referenceImages", [
    { width: 1024, height: 1 },
  ]);
  assert.equal(tooBig.length, 1);
  assert.equal(tooBig[0].bound, "maximum");
});

test("limitInputCount caps the list at maxItems and flags truncation", () => {
  const result = limitInputCount(["a", "b", "c", "d"], {
    type: "array",
    minItems: 1,
    maxItems: 2,
  });

  assert.deepEqual(result.items, ["a", "b"]);
  assert.equal(result.truncated, true);
  assert.equal(result.belowMin, false);
});

test("limitInputCount without maxItems keeps every item", () => {
  const result = limitInputCount(["a", "b"], { type: "array" });

  assert.deepEqual(result.items, ["a", "b"]);
  assert.equal(result.truncated, false);
  assert.equal(result.belowMin, false);
});

test("limitInputCount without a spec keeps every item", () => {
  const result = limitInputCount(["a", "b"], undefined);

  assert.deepEqual(result.items, ["a", "b"]);
  assert.equal(result.truncated, false);
  assert.equal(result.belowMin, false);
});

test("limitInputCount reports belowMin when the result is short of minItems", () => {
  const result = limitInputCount(["a"], {
    type: "array",
    minItems: 2,
    maxItems: 5,
  });

  assert.deepEqual(result.items, ["a"]);
  assert.equal(result.truncated, false);
  assert.equal(result.belowMin, true);
});

test("limitInputCount computes belowMin over the truncated result", () => {
  const result = limitInputCount(["a", "b", "c", "d"], {
    type: "array",
    minItems: 3,
    maxItems: 2,
  });

  assert.deepEqual(result.items, ["a", "b"]);
  assert.equal(result.truncated, true);
  assert.equal(result.belowMin, true);
});

test("limitInputCount does not mutate the received array", () => {
  const items = ["a", "b", "c"];

  limitInputCount(items, { type: "array", maxItems: 1 });

  assert.deepEqual(items, ["a", "b", "c"]);
});
