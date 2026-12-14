import type { AspectRatio, ModelSizeOption } from "@/types";

/**
 * Size of a video for a model that publishes both a `resolution` preset and fixed
 * width/height options titled by resolution (for example "720p (9:16)"). Picks the
 * option of the chosen resolution whose ratio is closest to the aspect ratio, so the
 * aspect ratio is honoured (a bare `resolution` follows the input media instead).
 * Returns null when no published size belongs to that resolution.
 */
export function pickVideoSize(
  schemaSizes: readonly ModelSizeOption[],
  resolution: string,
  aspectRatio: AspectRatio,
): [number, number] | null {
  const label = resolution.trim().toLowerCase();
  if (!label) return null;

  const [rw, rh] = aspectRatio.split(":").map(Number);
  const target = Math.log(rw / rh);

  let best: ModelSizeOption | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const size of schemaSizes) {
    const title = typeof size?.title === "string" ? size.title.trim().toLowerCase() : "";
    if (!title.startsWith(label) || !(size.width > 0) || !(size.height > 0)) continue;
    const distance = Math.abs(Math.log(size.width / size.height) - target);
    if (distance < bestDistance) {
      best = size;
      bestDistance = distance;
    }
  }
  return best ? [best.width, best.height] : null;
}
