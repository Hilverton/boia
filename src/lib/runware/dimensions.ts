import { STANDARD_SIZES } from "@/data/models";
import type { AspectRatio, ModelQuality, ModelSizeOption } from "@/types";

function area(size: ModelSizeOption): number {
  return size.width * size.height;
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
