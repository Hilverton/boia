import type { ModelRequestSpec } from "@/types";

export interface ImageTaskInput {
  air: string;
  taskUUID: string;
  positivePrompt: string;
  width: number;
  height: number;
  count: number;
  spec: ModelRequestSpec;
  referenceUrls: string[];
  modelQuality?: string;
  negativePrompt?: string;
}

export type ImageTaskResult =
  | { ok: true; task: Record<string, unknown> }
  | {
      ok: false;
      reason: "no-reference-input" | "reference-count" | "invalid-quality";
    };

/**
 * Builds the `imageInference` task for a model, adding reference images and the
 * model quality only when the model's schema allows them.
 */
export function buildImageTask(input: ImageTaskInput): ImageTaskResult {
  const {
    air,
    taskUUID,
    positivePrompt,
    width,
    height,
    count,
    spec,
    referenceUrls,
    modelQuality,
    negativePrompt,
  } = input;

  const task: Record<string, unknown> = {
    taskType: "imageInference",
    taskUUID,
    model: air,
    positivePrompt,
    ...(negativePrompt !== undefined ? { negativePrompt } : {}),
    width,
    height,
    numberResults: count,
    outputType: "URL",
    includeCost: true,
    includeUsage: true,
  };

  if (referenceUrls.length > 0) {
    const referenceImages = spec.inputs.referenceImages;
    if (!referenceImages) {
      return { ok: false, reason: "no-reference-input" };
    }
    if (
      referenceImages.minItems !== undefined &&
      referenceUrls.length < referenceImages.minItems
    ) {
      return { ok: false, reason: "reference-count" };
    }
    if (
      referenceImages.maxItems !== undefined &&
      referenceImages.maxItems < referenceUrls.length
    ) {
      return { ok: false, reason: "reference-count" };
    }
    task.inputs = { referenceImages: referenceUrls };
  }

  if (modelQuality !== undefined) {
    const allowed = spec.settingsQuality;
    if (!allowed || !allowed.includes(modelQuality)) {
      return { ok: false, reason: "invalid-quality" };
    }
    task.settings = { quality: modelQuality };
  }

  return { ok: true, task };
}
