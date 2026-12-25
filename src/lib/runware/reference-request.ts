import "server-only";

import { imageFactsFromDataUrl } from "@/lib/image-facts";
import type { Constraint, GenerationReference, ModelRequestSpec } from "@/types";

import type { Locale } from "../../i18n/config.ts";
import { runwareReferencesMessages } from "../../i18n/messages/app-lib-runware-references.ts";
import {
  attachmentImageFacts,
  validateInputImages,
} from "./constraints";
import {
  describeAttachments,
  detectConvention,
  extractHandles,
  mediaBodyLabel,
  rewritePrompt,
} from "./prompt-refs";
import { resolveElementReferences } from "./references";
import { logError } from "@/lib/safe-log";
import { translateMediaTags, type PromptHandles } from "../media-tags.ts";

export type ReferenceOutcome =
  | {
      ok: true;
      positivePrompt: string;
      referenceUrls: string[];
      /** The same references with their kind and origin, in the order they were sent. */
      references: GenerationReference[];
    }
  | { ok: false; status: number; error: string; detail?: string };

/** Distinct @handles that no model has reference slots for. */
export const MAX_PROMPT_HANDLES = 10;

/**
 * Turns the `@handle` elements cited in a prompt plus the images the user attached
 * into the prompt and the `referenceImages` list a model request needs. Shared by
 * the image and the video routes; `spec` is the model's request spec.
 */
export async function buildReferenceRequest(input: {
  userId: string;
  prompt: string;
  attachments: readonly string[];
  /** Storage paths of the uploaded attachments, in the same order. */
  attachmentPaths?: readonly string[];
  spec: ModelRequestSpec;
  constraints: Constraint[];
  ignoreMissing: boolean;
  /** Lifetime of the signed URLs of element images (video tasks may start later). */
  urlTtlSeconds?: number;
  /** Language of the error and detail texts; pt-BR when omitted. */
  locale?: Locale;
  /**
   * The handles of the prompt, split by the route into element handles and media tags. Every `@handle`
   * is an element handle when omitted.
   */
  promptHandles?: PromptHandles;
}): Promise<ReferenceOutcome> {
  const {
    userId,
    prompt,
    attachments,
    attachmentPaths = [],
    spec,
    constraints,
    ignoreMissing,
  } = input;
  const locale = input.locale ?? "pt-BR";
  const elementHandles = input.promptHandles?.elements ?? extractHandles(prompt);
  const mediaTags = new Set(input.promptHandles?.media ?? []);
  const t = runwareReferencesMessages[locale];
  const referenceInput = spec.inputs.referenceImages;
  const modelMax = referenceInput?.maxItems ?? null;
  const convention = detectConvention(spec.promptDescription);

  let positivePrompt = prompt;
  let referenceUrls: string[] = [];
  const references: GenerationReference[] = [];

  if (attachments.length > 0) {
    if (!referenceInput) {
      return {
        ok: false,
        status: 422,
        error: t.noReferenceImages,
      };
    }
    if (modelMax !== null && attachments.length > modelMax) {
      return { ok: false, status: 422, error: t.tooManyAttached };
    }
    // Attached images are the only reference images whose bytes/dimensions we know.
    const facts = attachmentImageFacts(attachments, imageFactsFromDataUrl);
    const violations = validateInputImages(
      constraints,
      "referenceImages",
      facts,
      undefined,
      locale,
    );
    if (violations.length > 0) {
      return {
        ok: false,
        status: 422,
        error: t.attachedOutOfLimits,
        detail: violations.map((violation) => violation.message).join("; "),
      };
    }
  }

  if (elementHandles.length > 0) {
    // Attached images take their slots first; elements share what is left.
    const maxItems = modelMax === null ? null : modelMax - attachments.length;
    let plan;
    try {
      plan = await resolveElementReferences({
        userId,
        prompt,
        handles: elementHandles,
        maxItems,
        ...(input.urlTtlSeconds === undefined ? {} : { ttlSeconds: input.urlTtlSeconds }),
      });
    } catch (error) {
      logError(
        "runware references: element lookup failed",
        error,
      );
      return { ok: false, status: 500, error: t.generationFailed };
    }

    if (!referenceInput) {
      // An `@word` that is not one of the user's elements is plain text for a text-only model.
      if (plan.refs.length > 0 && !ignoreMissing) {
        return {
          ok: false,
          status: 422,
          error: t.noReferenceImages,
        };
      }
    } else {
      if (!ignoreMissing) {
        const detail = [
          ...plan.missing.map((handle) => t.elementMissing(handle)),
          ...plan.noImages.map((handle) => t.elementNoImages(handle)),
          ...plan.dropped.map((handle) => t.elementDropped(handle, maxItems ?? 0)),
        ].join("; ");
        if (detail) {
          return {
            ok: false,
            status: 422,
            error: t.elementsFailed,
            detail,
          };
        }
      }

      if (plan.urls.length > 0) {
        referenceUrls = plan.urls;
        // The plan lists the handles in prompt order and each ref knows how many
        // images it contributed, so every URL maps back to its element.
        let urlIndex = 0;
        for (const ref of plan.refs) {
          for (let i = 0; i < ref.imageCount; i += 1) {
            const url = plan.urls[urlIndex];
            const path = plan.paths[urlIndex];
            urlIndex += 1;
            if (!url) continue;
            references.push({
              path,
              kind: "image",
              origin: "element",
              label: `@${ref.handle}`,
            });
          }
        }
        positivePrompt = rewritePrompt({ prompt, convention, elements: plan.refs });
      }
    }
  }

  // A media tag takes the label of its reference: an image is numbered after the element images, which
  // are the ones referenced so far (`referenceUrls` holds them until the attachments are added below).
  if (mediaTags.size > 0) {
    const imageOffset = referenceUrls.length;
    positivePrompt = translateMediaTags(positivePrompt, mediaTags, (tag) =>
      mediaBodyLabel(tag, convention, imageOffset),
    );
  }

  if (attachments.length > 0) {
    positivePrompt += describeAttachments(convention, referenceUrls.length + 1, attachments.length);
    // The attachments were uploaded to Storage before the request: the row keeps
    // the path, and the panel signs it on read.
    attachmentPaths.forEach((path, index) => {
      references.push({
        path,
        kind: "image",
        origin: "attachment",
        label: `Anexo ${index + 1}`,
      });
    });
    referenceUrls = [...referenceUrls, ...attachments];
  }

  return { ok: true, positivePrompt, referenceUrls, references };
}
