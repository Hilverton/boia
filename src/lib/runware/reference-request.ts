import "server-only";

import { imageFactsFromDataUrl } from "@/lib/image-facts";
import type { Constraint, GenerationReference, ModelRequestSpec } from "@/types";

import {
  attachmentImageFacts,
  validateInputImages,
} from "./constraints";
import {
  describeAttachments,
  detectConvention,
  extractHandles,
  rewritePrompt,
} from "./prompt-refs";
import { resolveElementReferences } from "./references";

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
        error: "Este modelo não aceita imagens de referência.",
      };
    }
    if (modelMax !== null && attachments.length > modelMax) {
      return { ok: false, status: 422, error: "Muitas imagens anexadas para este modelo." };
    }
    // Attached images are the only reference images whose bytes/dimensions we know.
    const facts = attachmentImageFacts(attachments, imageFactsFromDataUrl);
    const violations = validateInputImages(constraints, "referenceImages", facts);
    if (violations.length > 0) {
      return {
        ok: false,
        status: 422,
        error: "Imagem anexada fora dos limites do modelo.",
        detail: violations.map((violation) => violation.message).join("; "),
      };
    }
  }

  if (extractHandles(prompt).length > 0) {
    // Attached images take their slots first; elements share what is left.
    const maxItems = modelMax === null ? null : modelMax - attachments.length;
    let plan;
    try {
      plan = await resolveElementReferences({
        userId,
        prompt,
        maxItems,
        ...(input.urlTtlSeconds === undefined ? {} : { ttlSeconds: input.urlTtlSeconds }),
      });
    } catch (error) {
      console.error(
        "runware references: element lookup failed",
        error instanceof Error ? error.message : "unknown",
      );
      return { ok: false, status: 500, error: "Falha na geração." };
    }

    if (!referenceInput) {
      // An `@word` that is not one of the user's elements is plain text for a text-only model.
      if (plan.refs.length > 0 && !ignoreMissing) {
        return {
          ok: false,
          status: 422,
          error: "Este modelo não aceita imagens de referência.",
        };
      }
    } else {
      if (!ignoreMissing) {
        const detail = [
          ...plan.missing.map((handle) => `@${handle} (não encontrado)`),
          ...plan.noImages.map((handle) => `@${handle} (sem imagens)`),
          ...plan.dropped.map(
            (handle) => `@${handle} (acima do limite de ${maxItems ?? 0} imagens do modelo)`,
          ),
        ].join("; ");
        if (detail) {
          return {
            ok: false,
            status: 422,
            error: "Não foi possível usar os elementos citados.",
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
