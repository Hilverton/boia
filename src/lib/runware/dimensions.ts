import { STANDARD_SIZES } from "../../data/models.ts";
import type { AspectRatio, ModelQuality, ModelSizeOption } from "@/types";

function area(size: ModelSizeOption): number {
  return size.width * size.height;
}

/** Canonical order, identical to the picker labels in `PromptComposer`. */
const ASPECT_RATIO_VALUES: AspectRatio[] = [
  "1:1", "16:9", "9:16", "4:5", "5:4", "3:2", "2:3", "4:3", "3:4", "21:9",
];

function ratioDistance(a: AspectRatio, width: number, height: number): number {
  const [rw, rh] = a.split(":").map(Number);
  return Math.abs(Math.log(width / height) - Math.log(rw / rh));
}

export interface ReachableAspectRatio {
  aspectRatio: AspectRatio;
  /** `title` of every published size the server would resolve to this ratio. */
  titles: string[];
}

/**
 * Aspect ratios a model's published sizes can actually resolve to, using the same
 * `Math.log(w/h)` distance as `pickDimensions`. Returns `null` when there is no
 * usable size list, meaning the caller must offer every aspect ratio.
 */
export function reachableAspectRatios(sizes: ModelSizeOption[]): ReachableAspectRatio[] | null {
  if (!Array.isArray(sizes) || sizes.length === 0) return null;

  const grouped = new Map<AspectRatio, string[]>();
  const groupedSizes = new Map<AspectRatio, ModelSizeOption[]>();
  let hasValidSize = false;

  for (const size of sizes) {
    if (!size || !(size.width > 0) || !(size.height > 0)) continue;
    hasValidSize = true;

    let closest: AspectRatio | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const candidate of ASPECT_RATIO_VALUES) {
      const distance = ratioDistance(candidate, size.width, size.height);
      if (distance < bestDistance) {
        closest = candidate;
        bestDistance = distance;
      }
    }
    if (!closest) continue;
    const titles = grouped.get(closest) ?? [];
    titles.push(size.title);
    grouped.set(closest, titles);
    groupedSizes.set(closest, [...(groupedSizes.get(closest) ?? []), size]);
  }

  if (!hasValidSize) return null;

  // Only offer a ratio whose generation really lands on one of its own sizes:
  // the server picks size-by-ratio, which can differ from ratio-by-size near ties.
  const resolvesToOwnSize = (value: AspectRatio): boolean => {
    const [w, h] = pickDimensions(sizes, value, "1K");
    return (groupedSizes.get(value) ?? []).some((s) => s.width === w && s.height === h);
  };

  const offered = ASPECT_RATIO_VALUES.filter(
    (value) => grouped.has(value) && resolvesToOwnSize(value),
  ).map((aspectRatio) => ({
    aspectRatio,
    titles: grouped.get(aspectRatio)!,
  }));
  return offered.length > 0 ? offered : null;
}

/** Closest offered ratio to the current one, using the same log-ratio distance. */
export function nearestAspectRatio(target: AspectRatio, offered: AspectRatio[]): AspectRatio {
  if (offered.length === 0) return target;
  const [tw, th] = target.split(":").map(Number);
  return offered.reduce((best, candidate) =>
    ratioDistance(candidate, tw, th) < ratioDistance(best, tw, th) ? candidate : best,
  );
}

/**
 * Picks the dimensions for a generation.
 *
 * When the model publishes a fixed set of sizes, choose the one whose ratio is
 * closest to the requested aspect ratio. Ties go to the larger area for 2K/4K
 * and to the smaller area for 1K. Otherwise fall back to the standard map.
 */
export function pickDimensions(
  schemaSizes: ModelSizeOption[],
  aspectRatio: AspectRatio,
  quality: ModelQuality,
): [number, number] {
  if (!Array.isArray(schemaSizes) || schemaSizes.length === 0) {
    return STANDARD_SIZES[quality][aspectRatio];
  }

  const [rw, rh] = aspectRatio.split(":").map(Number);
  const target = Math.log(rw / rh);

  let best: ModelSizeOption | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const size of schemaSizes) {
    if (!size || !(size.width > 0) || !(size.height > 0)) continue;
    const distance = Math.abs(Math.log(size.width / size.height) - target);
    const isCloser = distance < bestDistance;
    const isTie =
      distance === bestDistance &&
      best !== null &&
      (quality === "1K"
        ? area(size) < area(best)
        : area(size) > area(best));

    if (isCloser || isTie) {
      best = size;
      bestDistance = distance;
    }
  }

  if (!best) return STANDARD_SIZES[quality][aspectRatio];
  return [best.width, best.height];
}
