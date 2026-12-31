import type { ModelPricing } from "@/types";

import { estimateTokenPrice } from "./token-pricing.ts";

export type PriceEstimate = { kind: "from"; usd: number; unit: string } | { kind: "unknown" };

/** Selected settings that change which published rate applies. */
export interface PriceEstimateConfig {
  quality?: string;
  resolution?: string;
  aspectRatio?: string;
  /** Number of outputs (batch for images, 1 for video). */
  count?: number;
  /** Selected video duration, in seconds. */
  durationSeconds?: number;
  /** Compute seconds for `computeSecond` rates; derived from examples when absent. */
  computeSeconds?: number;
  /** Final prompt text, counted by tokenizer for token-billed models. */
  prompt?: string;
  /** Number of attached reference images. */
  references?: number;
  /** Output resolution tier: 1K, 2K or 4K. */
  resolutionTier?: string;
  /** Catalog id, used to select measured token counts per model. */
  modelId?: string;
}

export type ConfiguredPriceEstimate =
  | {
      kind: "exact" | "from";
      usd: number;
      unit: string;
      label?: string;
      /** Rate is per second and no length was picked: show the price as `/s`. */
      perSecond?: boolean;
    }
  | { kind: "unknown" };

/** Lowest unconditional, finite USD `amount`; anything else is unknown. */
export function estimatePrice(pricing: ModelPricing | null): PriceEstimate {
  if (!pricing) return { kind: "unknown" };
  if (pricing.currency !== "USD") return { kind: "unknown" };
  if (pricing.basis !== undefined) return { kind: "unknown" };

  const rates = pricing.rates;
  if (!rates || rates.length === 0) return { kind: "unknown" };

  let best: (typeof rates)[number] | null = null;
  for (const rate of rates) {
    if (rate.after !== undefined) continue;
    if (!Number.isFinite(rate.amount) || rate.amount < 0) continue;
    if (best === null || rate.amount < best.amount) best = rate;
  }

  if (best === null) return { kind: "unknown" };
  return { kind: "from", usd: best.amount, unit: best.unit };
}

function normalizeLabel(label: string): string {
  return label.trim().toLowerCase().replace(/[\s_-]/g, "");
}

/**
 * Compute seconds implied by published example prices at a per-second rate.
 * Prefers examples whose free-text `configuration` mentions the selected
 * quality/resolution/aspect ratio, so the estimate moves when they change;
 * falls back to every example when none match.
 */
function impliedComputeSeconds(
  pricing: ModelPricing,
  rateAmount: number,
  config: PriceEstimateConfig,
): number | undefined {
  if (!Number.isFinite(rateAmount) || rateAmount <= 0) return undefined;
  const samples = [...(pricing.examples ?? []), ...(pricing.measured ?? [])];

  const labels = [config.resolutionTier, config.resolution, config.quality, config.aspectRatio]
    .filter((value): value is string => !!value)
    .map((value) => value.toLowerCase());
  const matching =
    labels.length > 0
      ? samples.filter((sample) =>
          labels.some((label) => sample.configuration.toLowerCase().includes(label)),
        )
      : [];

  const seconds = (matching.length > 0 ? matching : samples)
    .map((sample) => sample.price / rateAmount)
    .filter((value) => Number.isFinite(value) && value > 0);
  if (seconds.length === 0) return undefined;
  return seconds.reduce((sum, value) => sum + value, 0) / seconds.length;
}

/**
 * Estimate for the current configuration, using the model's own published rates.
 * A rate `label` (1K, 720p, 16:9...) wins over the generic rate. When no label
 * matches, the result stays "from" so the button never promises a wrong price.
 */
export function estimateConfiguredPrice(
  pricing: ModelPricing | null,
  config: PriceEstimateConfig,
): ConfiguredPriceEstimate {
  const tokenEstimate = estimateTokenPrice(pricing, config);
  if (tokenEstimate) return tokenEstimate;

  if (estimatePrice(pricing).kind === "unknown" || !pricing) {
    return { kind: "unknown" };
  }

  const eligible = (pricing.rates ?? []).filter(
    (rate) =>
      rate.after === undefined && Number.isFinite(rate.amount) && rate.amount >= 0,
  );
  if (eligible.length === 0) return { kind: "unknown" };

  const preferredUnits =
    config.durationSeconds !== undefined
      ? ["durationSecond", "output"]
      : ["output", "durationSecond"];
  const unit =
    preferredUnits.find((candidate) => eligible.some((rate) => rate.unit === candidate)) ??
    eligible[0].unit;
  const candidates = eligible.filter((rate) => rate.unit === unit);

  const configLabels = [config.resolution, config.quality, config.aspectRatio]
    .filter((value): value is string => !!value)
    .map(normalizeLabel);
  const labeled = candidates.filter((rate) => !!rate.label);
  const matching = labeled.find(
    (rate) => !!rate.label && configLabels.includes(normalizeLabel(rate.label)),
  );

  let chosen = matching;
  let exact = !!matching;
  if (!chosen) {
    chosen = candidates.reduce((best, rate) => (rate.amount < best.amount ? rate : best));
    // With no published variants the generic rate is the real one; otherwise it is only a floor.
    exact = labeled.length === 0;
  }

  let quantity = 1;
  let perSecond = false;
  if (unit === "output") {
    quantity = Math.max(1, config.count ?? 1);
  } else if (unit === "durationSecond") {
    if (config.durationSeconds === undefined) perSecond = true;
    else quantity = Math.max(1, config.durationSeconds);
  } else if (unit === "computeSecond") {
    const seconds = config.computeSeconds ?? impliedComputeSeconds(pricing, chosen.amount, config);
    if (seconds === undefined) perSecond = true;
    else quantity = Math.max(1, seconds) * Math.max(1, config.count ?? 1);
  } else {
    exact = false;
  }

  // Derived seconds and per-second rates are floors, not a promised final price.
  if (perSecond || (unit === "computeSecond" && config.computeSeconds === undefined)) {
    exact = false;
  }
  // Tiered rates (`after`) can add cost: never call a tiered estimate exact.
  if ((pricing.rates ?? []).some((rate) => rate.after !== undefined)) exact = false;

  return {
    kind: exact ? "exact" : "from",
    usd: chosen.amount * quantity,
    unit,
    label: chosen.label,
    ...(perSecond ? { perSecond: true } : {}),
  };
}

/** Two-decimal USD display used everywhere a value is shown. */
export function formatUsd(n: number): string {
  const value = Math.abs(n).toFixed(2);
  return n < 0 && value !== "0.00" ? `-$${value}` : `$${value}`;
}

/** Kept as an alias so existing callers share the same two-decimal output. */
export function formatUsdButton(n: number): string {
  return formatUsd(n);
}
