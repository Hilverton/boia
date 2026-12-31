import assert from "node:assert/strict";
import test from "node:test";

import type { ModelPricing, PricingRate } from "@/types";

import { estimateConfiguredPrice, estimatePrice, formatUsd, formatUsdButton } from "./pricing.ts";
import { countTextTokens } from "./token-pricing.ts";

const rate = (amount: number, unit: string, label?: string, after?: number): PricingRate => ({
  amount,
  unit,
  display: `$${amount}`,
  ...(label ? { label } : {}),
  ...(after !== undefined ? { after } : {}),
});

const pricing = (rates: PricingRate[], extra: Partial<ModelPricing> = {}): ModelPricing => ({
  currency: "USD",
  rates,
  ...extra,
});

test("USD display always uses two decimal places", () => {
  assert.equal(formatUsd(0.6118), "$0.61");
  assert.equal(formatUsd(0.03), "$0.03");
  assert.equal(formatUsd(0.004), "$0.00");
  assert.equal(formatUsd(10), "$10.00");
  assert.equal(formatUsd(-0.14), "-$0.14");
  assert.equal(formatUsd(-0.001), "$0.00");
  assert.equal(formatUsdButton(0.6118), "$0.61");
  assert.equal(formatUsdButton(0.03), "$0.03");
});

test("generic output rate scales with batch count", () => {
  const result = estimateConfiguredPrice(pricing([rate(0.005, "output")]), { count: 4 });
  assert.deepEqual(result, { kind: "exact", usd: 0.02, unit: "output", label: undefined });
});

test("quality label selects the matching rate", () => {
  const model = pricing([
    rate(0.01, "output", "1K"),
    rate(0.02, "output", "2K"),
    rate(0.04, "output", "4K"),
  ]);
  const result = estimateConfiguredPrice(model, { quality: "2K", count: 2 });
  assert.deepEqual(result, { kind: "exact", usd: 0.04, unit: "output", label: "2K" });
});

test("unmatched label falls back to the lowest rate as a floor", () => {
  const model = pricing([rate(0.01, "output", "1K"), rate(0.04, "output", "4K")]);
  const result = estimateConfiguredPrice(model, { quality: "8K", count: 4 });
  assert.equal(result.kind, "from");
  assert.ok(Math.abs(result.usd - 0.04) < 1e-9);
});

test("aspect ratio label selects the matching rate", () => {
  const model = pricing([rate(0.01, "output", "1:1"), rate(0.03, "output", "16:9")]);
  const result = estimateConfiguredPrice(model, { aspectRatio: "16:9" });
  assert.deepEqual(result, { kind: "exact", usd: 0.03, unit: "output", label: "16:9" });
});

test("video duration and resolution produce an exact estimate", () => {
  const model = pricing([rate(0.05, "durationSecond", "720p"), rate(0.1, "durationSecond", "1080p")]);
  const result = estimateConfiguredPrice(model, { resolution: "1080p", durationSeconds: 4 });
  assert.deepEqual(result, { kind: "exact", usd: 0.4, unit: "durationSecond", label: "1080p" });
});

test("duration without a selected length is only a per-second floor", () => {
  const result = estimateConfiguredPrice(pricing([rate(0.05, "durationSecond")]), {});
  assert.deepEqual(result, {
    kind: "from",
    usd: 0.05,
    unit: "durationSecond",
    label: undefined,
    perSecond: true,
  });
});

test("tiered rates are never exact", () => {
  const model = pricing([rate(0.01, "output"), rate(0.02, "output", undefined, 1)]);
  const result = estimateConfiguredPrice(model, { count: 2 });
  assert.equal(result.kind, "from");
});

test("computeSecond rate scales with explicit seconds and count", () => {
  const result = estimateConfiguredPrice(pricing([rate(0.002, "computeSecond")]), {
    computeSeconds: 15,
    count: 2,
  });
  assert.equal(result.kind, "exact");
  assert.ok(Math.abs(result.usd - 0.06) < 1e-9);
});

test("computeSecond rate derives seconds from published examples", () => {
  const model = pricing([rate(0.002, "computeSecond")], {
    examples: [
      { configuration: "a", price: 0.04 },
      { configuration: "b", price: 0.06 },
    ],
  });
  const result = estimateConfiguredPrice(model, { count: 1 });
  assert.equal(result.kind, "from");
  assert.ok(Math.abs(result.usd - 0.05) < 1e-9);
});

test("computeSecond without seconds or examples is a per-second floor", () => {
  const result = estimateConfiguredPrice(pricing([rate(0.002, "computeSecond")]), {});
  assert.deepEqual(result, {
    kind: "from",
    usd: 0.002,
    unit: "computeSecond",
    label: undefined,
    perSecond: true,
  });
});

test("token-based pricing stays unknown without token rates", () => {
  assert.equal(estimatePrice(pricing([rate(0.01, "output")], { basis: "token" })).kind, "unknown");
  assert.equal(
    estimateConfiguredPrice(pricing([rate(0.01, "output")], { basis: "token" }), {}).kind,
    "unknown",
  );
});

const gptImagePricing = (extra: Partial<ModelPricing> = {}): ModelPricing =>
  pricing(
    [
      rate(0.000005, "inputToken", "Text input"),
      rate(0.000008, "inputToken", "Image input"),
      rate(0.00003, "outputToken", "Image output"),
    ],
    { basis: "token", ...extra },
  );

test("o200k tokenizer counts prompt words", () => {
  assert.equal(countTextTokens("A cat"), 2);
  assert.equal(countTextTokens(""), 0);
});

test("token model: prompt tokens plus measured tier tokens", () => {
  const result = estimateConfiguredPrice(gptImagePricing(), {
    prompt: "A cat",
    resolutionTier: "1K",
    modelId: "openai-gpt-image-2-5-flare",
  });
  const expected = 2 * 0.000005 + 439 * 0.00003;
  assert.equal(result.kind, "exact");
  assert.ok(Math.abs(result.usd - expected) < 1e-9);
});

test("references and tier change the token estimate", () => {
  const result = estimateConfiguredPrice(gptImagePricing(), {
    prompt: "A cat",
    references: 2,
    resolutionTier: "4K",
    modelId: "openai-gpt-image-2-5-flare",
  });
  const expected = 2 * 0.000005 + 2 * 1100 * 0.000008 + 1483 * 0.00003;
  assert.equal(result.kind, "exact");
  assert.ok(Math.abs(result.usd - expected) < 1e-9);
});

test("add-on rates do not replace the base image token rates", () => {
  const model = gptImagePricing({
    rates: [
      rate(0.000005, "inputToken", "Text input"),
      rate(0.000008, "inputToken", "Image input"),
      rate(0.00003, "outputToken", "Image output"),
      rate(1e-7, "inputToken", "SVG authoring · GPT-6 Luna · Input"),
      rate(5e-7, "outputToken", "SVG authoring · GPT-6 Luna · Output"),
    ],
  });
  const result = estimateConfiguredPrice(model, {
    prompt: "A cat",
    modelId: "openai-gpt-image-2-6-flare",
  });
  const expected = 2 * 0.000005 + 439 * 0.00003;
  assert.equal(result.kind, "exact");
  assert.ok(Math.abs(result.usd - expected) < 1e-9);
});

test("unknown token models fall back to published examples", () => {
  const model = gptImagePricing({
    examples: [{ configuration: "a", price: 0.02 }, { configuration: "b", price: 0.04 }],
  });
  const result = estimateConfiguredPrice(model, {
    prompt: "A cat",
    modelId: "unknown-token-model",
  });
  assert.deepEqual(result, { kind: "from", usd: 0.03, unit: "token" });
});

test("unknown token models recalculate when quality changes among matching examples", () => {
  const model = gptImagePricing({
    examples: [
      { configuration: "1K output", price: 0.02 },
      { configuration: "4K output", price: 0.08 },
    ],
  });
  const low = estimateConfiguredPrice(model, {
    prompt: "A cat",
    modelId: "unknown-token-model",
    quality: "1K",
  });
  const high = estimateConfiguredPrice(model, {
    prompt: "A cat",
    modelId: "unknown-token-model",
    quality: "4K",
  });
  assert.deepEqual(low, { kind: "from", usd: 0.02, unit: "token" });
  assert.deepEqual(high, { kind: "from", usd: 0.08, unit: "token" });
});

test("computeSecond rate recalculates when quality changes among matching examples", () => {
  const model = pricing([rate(0.002, "computeSecond")], {
    examples: [
      { configuration: "1K output", price: 0.02 },
      { configuration: "4K output", price: 0.08 },
    ],
  });
  const low = estimateConfiguredPrice(model, { count: 1, quality: "1K" });
  const high = estimateConfiguredPrice(model, { count: 1, quality: "4K" });
  assert.ok("usd" in low && Math.abs(low.usd - 0.02) < 1e-9);
  assert.ok("usd" in high && Math.abs(high.usd - 0.08) < 1e-9);
});

test("a shared aspect ratio or a longer tier name does not hide the selected quality", () => {
  const model = pricing([rate(0.002, "computeSecond")], {
    examples: [
      { configuration: "1K output, 1:1", price: 0.02 },
      { configuration: "4K output, 1:1", price: 0.08 },
      { configuration: "14K frames, 11:10", price: 0.5 },
    ],
  });
  for (const [quality, usd] of [["1K", 0.02], ["4K", 0.08]] as const) {
    const result = estimateConfiguredPrice(model, { count: 1, quality, aspectRatio: "1:1" });
    assert.ok("usd" in result && Math.abs(result.usd - usd) < 1e-9);
  }
});
