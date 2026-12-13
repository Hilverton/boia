import type { ModelPricing } from "@/types";

export type PriceEstimate = { kind: "from"; usd: number; unit: string } | { kind: "unknown" };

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

export function formatUsd(n: number): string {
  return `$${n.toFixed(n < 0.01 ? 5 : 4)}`;
}
