import { Tiktoken } from "js-tiktoken/lite";
import o200kBase from "js-tiktoken/ranks/o200k_base";

import type { ModelPricing } from "@/types";

import type { ConfiguredPriceEstimate, PriceEstimateConfig } from "./pricing.ts";

const encoder = new Tiktoken(o200kBase);

/** Tokenizer approximation: Runware does not publish per-model tokenizers. */
export function countTextTokens(text: string): number {
  return text.trim() ? encoder.encode(text).length : 0;
}

/** GPT Image 2.5/2.6: measured image-input tokens per reference, and medium output tokens by tier. */
const GPT_IMAGE_IDS = /^openai-gpt-image-2-[56]-/;
const IMAGE_TOKENS_PER_REFERENCE = 1100;
const OUTPUT_TOKENS: Record<string, number> = {
  "1K": 439,
  "2K": 892,
  "4K": 1483,
};

function baseRate(
  pricing: ModelPricing,
  unit: string,
  label: string,
) {
  const needle = label.toLowerCase();
  const rates = pricing.rates ?? [];
  return (
    rates.find(
      (rate) =>
        rate.unit === unit &&
        !/svg authoring/i.test(rate.label ?? "") &&
        !!rate.label &&
        rate.label.toLowerCase().includes(needle),
    ) ??
    rates.find(
      (rate) => rate.unit === unit && !/svg authoring/i.test(rate.label ?? ""),
    ) ??
    null
  );
}

/**
 * Narrows published examples to those whose free-text `configuration` mentions
 * the selected settings. Each setting narrows the previous set and is skipped
 * when nothing matches it, so aspect ratio (applied last) cannot undo quality
 * or resolution. Labels match whole tokens: "2K" does not match "12K".
 */
export function matchExamples<T extends { configuration: string }>(
  samples: T[],
  config: PriceEstimateConfig,
): T[] {
  let matching = samples;
  for (const label of [
    config.resolutionTier,
    config.resolution,
    config.quality,
    config.aspectRatio,
  ]) {
    if (!label) continue;
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, "i");
    const narrowed = matching.filter((sample) => pattern.test(sample.configuration));
    if (narrowed.length > 0) matching = narrowed;
  }
  return matching;
}

/** Averages the published examples that best match the selected settings. */
function averageExampleUsd(pricing: ModelPricing, config: PriceEstimateConfig): number | null {
  const examples = pricing.examples ?? pricing.measured ?? [];
  if (examples.length === 0) return null;

  const prices = matchExamples(examples, config)
    .map((sample) => sample.price)
    .filter((price) => Number.isFinite(price) && price >= 0);
  if (prices.length === 0) return null;
  return prices.reduce((sum, price) => sum + price, 0) / prices.length;
}

/**
 * Token-billed models (`basis: "token"`) cannot be priced per output. Cost is
 * text tokens x text rate + image-input tokens x image rate + output tokens x
 * output rate. Known GPT Image tiers use measured token counts; other models
 * fall back to the published example prices.
 */
export function estimateTokenPrice(
  pricing: ModelPricing | null,
  config: PriceEstimateConfig,
): ConfiguredPriceEstimate | null {
  if (!pricing || pricing.currency !== "USD") return null;
  const rates = pricing.rates ?? [];
  const hasTokenRates =
    pricing.basis === "token" || rates.some((rate) => /Token$/i.test(rate.unit));
  if (!hasTokenRates) return null;

  const textRate = baseRate(pricing, "inputToken", "Text input");
  const imageRate = baseRate(pricing, "inputToken", "Image input");
  const outputRate = baseRate(pricing, "outputToken", "Image output");
  if (!outputRate) return { kind: "unknown" };

  const textTokens = countTextTokens(config.prompt ?? "");
  const isGptImage = !!config.modelId && GPT_IMAGE_IDS.test(config.modelId);
  const imageTokens = isGptImage ? (config.references ?? 0) * IMAGE_TOKENS_PER_REFERENCE : 0;
  const outputTokens = isGptImage
    ? (OUTPUT_TOKENS[config.resolutionTier ?? "1K"] ?? OUTPUT_TOKENS["1K"])
    : null;

  if (outputTokens !== null) {
    const textUsd = textTokens * (textRate?.amount ?? 0);
    const imageUsd = imageTokens * (imageRate?.amount ?? 0);
    return {
      kind: "exact",
      usd: textUsd + imageUsd + outputTokens * outputRate.amount,
      unit: "token",
    };
  }

  const exampleUsd = averageExampleUsd(pricing, config);
  if (exampleUsd === null) return { kind: "unknown" };
  return { kind: "from", usd: exampleUsd, unit: "token" };
}
