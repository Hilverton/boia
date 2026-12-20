import type { ModelInputSpec } from "@/types";

/** A video can be pinned by its first and last frame: more than two is not a frame input. */
export const MAX_FRAME_IMAGES = 2;

export type FrameSlot = "first" | "last";

export interface FrameImageInput {
  image: string;
  frame: FrameSlot;
}

/** How many frames the model accepts, capped by what the UI can show. */
export function frameImageLimit(spec: ModelInputSpec | undefined): number {
  const max = spec?.maxItems;
  return Math.min(max === undefined ? MAX_FRAME_IMAGES : max, MAX_FRAME_IMAGES);
}

/** Null when the count is usable; otherwise the message the route returns. */
export function validateFrameImageCount(
  count: number,
  spec: ModelInputSpec | undefined,
): string | null {
  if (count === 0) return "Escolha pelo menos o primeiro quadro.";
  const min = spec?.minItems;
  if (min !== undefined && count < min) {
    return `Este modelo precisa de ${min} quadros.`;
  }
  const limit = frameImageLimit(spec);
  if (count > limit) {
    return limit === 1
      ? "Este modelo aceita só o primeiro quadro."
      : `Máximo de ${limit} quadros para este modelo.`;
  }
  return null;
}

/** First image is the first frame, the second (when accepted) is the last one. */
export function buildFrameImageInputs(
  images: readonly string[],
  spec?: ModelInputSpec,
): FrameImageInput[] {
  return images.slice(0, frameImageLimit(spec)).map((image, index) => ({
    image,
    frame: index === 0 ? "first" : "last",
  }));
}

export function frameImageLabel(index: number): string {
  return index === 0 ? "Primeiro quadro" : "Último quadro";
}
