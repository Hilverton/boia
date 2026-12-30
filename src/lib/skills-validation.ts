// Validação pura das Skills (zod 4). Sem import de supabase: pode ser testada
// com `node --test` e reutilizada pelas rotas. Mensagens em pt-BR por padrão;
// `buildCreateSkillSchema` / `buildPatchSkillSchema` aceitam o locale.

import * as z from "zod";

import type { Locale } from "../i18n/config.ts";
import { skillValidationMessages } from "../i18n/messages/app-lib-skills-validation.ts";

import { MAX_SKILL_MATERIALS, SKILL_OUTPUT_TYPES } from "./skills.ts";

type SkillMessages = (typeof skillValidationMessages)[Locale];

const LABEL_RE = /^[A-Za-z][A-Za-z0-9_]{0,19}$/;

function buildMaterialSchema(t: SkillMessages) {
  return z.object({
    label: z.string().regex(LABEL_RE, t.labelInvalid),
    dataUrl: z.string().min(1, t.materialImageInvalid),
  });
}

/**
 * No POST os textos opcionais são string (possivelmente vazia) ou ausência;
 * `null` é recusado — a S3 envia string vazia ou omite o campo. No PATCH,
 * `null` é aceito e limpa a coluna (ver `patchText`).
 */
function createText(t: SkillMessages, max: number, label: string) {
  return z
    .string()
    .trim()
    .max(max, t.fieldTooLong(label, max))
    .optional()
    .transform((value) => (value === undefined || value === "" ? null : value));
}

/** On PATCH, absence stays undefined (keep the column) while null/"" means clear it. */
function patchText(t: SkillMessages, max: number, label: string) {
  return z
    .string()
    .trim()
    .max(max, t.fieldTooLong(label, max))
    .nullable()
    .optional()
    .transform((value) =>
      value === undefined ? undefined : value === null || value === "" ? null : value,
    );
}

/**
 * Primeiro rótulo adicionado que repete um rótulo mantido ou outro adicionado,
 * sem diferenciar caixa; `null` quando todos são únicos. Usado pelo PATCH para
 * cobrir também os materiais que ficaram (o zod só compara os novos).
 */
export function findDuplicateLabel(kept: string[], added: string[]): string | null {
  const seen = new Set<string>();
  for (const label of kept) seen.add(label.toLowerCase());
  for (const label of added) {
    const key = label.toLowerCase();
    if (seen.has(key)) return label;
    seen.add(key);
  }
  return null;
}

function hasUniqueLabels(materials: unknown): boolean {
  if (materials === undefined) return true;
  if (!Array.isArray(materials)) return false;
  const seen = new Set<string>();
  for (const material of materials) {
    const label = (material as { label?: unknown })?.label;
    if (typeof label !== "string") return false;
    const key = label.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

/** Schema of the POST body. `locale` only changes the error messages shown to the user. */
export function buildCreateSkillSchema(locale: Locale = "pt-BR") {
  const t = skillValidationMessages[locale];
  return z
    .object({
      name: z
        .string()
        .trim()
        .min(1, t.nameRequired)
        .max(40, t.nameTooLong(40)),
      summary: z
        .string()
        .trim()
        .min(1, t.summaryRequired)
        .max(120, t.summaryTooLong(120)),
      whenToUse: createText(t, 200, t.fieldWhenToUse),
      howToUse: createText(t, 200, t.fieldHowToUse),
      expectedOutput: createText(t, 200, t.fieldExpectedOutput),
      outputType: z.enum(SKILL_OUTPUT_TYPES).default("image"),
      presetPrompt: createText(t, 50000, t.fieldPresetPrompt),
      materials: z
        .array(buildMaterialSchema(t))
        .max(MAX_SKILL_MATERIALS, t.materialsMax(MAX_SKILL_MATERIALS))
        .default([]),
      coverDataUrl: z.string().min(1, t.coverImageInvalid).optional(),
    })
    .refine((value) => hasUniqueLabels(value.materials), {
      message: t.labelDuplicate,
      path: ["materials"],
    });
}

/** Schema of the PATCH body. `locale` only changes the error messages shown to the user. */
export function buildPatchSkillSchema(locale: Locale = "pt-BR") {
  const t = skillValidationMessages[locale];
  return z
    .object({
      name: z
        .string()
        .trim()
        .min(1, t.nameRequired)
        .max(40, t.nameTooLong(40))
        .optional(),
      summary: z
        .string()
        .trim()
        .min(1, t.summaryRequired)
        .max(120, t.summaryTooLong(120))
        .optional(),
      whenToUse: patchText(t, 200, t.fieldWhenToUse),
      howToUse: patchText(t, 200, t.fieldHowToUse),
      expectedOutput: patchText(t, 200, t.fieldExpectedOutput),
      outputType: z.enum(SKILL_OUTPUT_TYPES).optional(),
      presetPrompt: patchText(t, 50000, t.fieldPresetPrompt),
      keepMaterialIds: z.array(z.uuid()).optional(),
      materials: z
        .array(buildMaterialSchema(t))
        .max(MAX_SKILL_MATERIALS, t.materialsMax(MAX_SKILL_MATERIALS))
        .optional(),
      coverDataUrl: z.string().min(1, t.coverImageInvalid).nullable().optional(),
    })
    .refine((value) => hasUniqueLabels(value.materials), {
      message: t.labelDuplicate,
      path: ["materials"],
    });
}

/** pt-BR schemas used by the routes today; the same shape for every locale. */
export const createSkillSchema = buildCreateSkillSchema("pt-BR");
export const patchSkillSchema = buildPatchSkillSchema("pt-BR");

export type SkillMaterialInput = z.infer<ReturnType<typeof buildMaterialSchema>>;
export type CreateSkillInput = z.infer<typeof createSkillSchema>;
export type PatchSkillInput = z.infer<typeof patchSkillSchema>;
