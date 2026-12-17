// Validação pura das Skills (zod 4). Sem import de supabase: pode ser testada
// com `node --test` e reutilizada pelas rotas. Mensagens em pt-BR.

import * as z from "zod";

import { MAX_SKILL_MATERIALS, SKILL_OUTPUT_TYPES } from "./skills.ts";

const LABEL_RE = /^[A-Za-z][A-Za-z0-9_]{0,19}$/;
const LABEL_MSG = "Rótulo inválido. Use letras, números e _, começando com uma letra (ex.: Image1).";
const DUPLICATE_LABEL_MSG = "Rótulos de materiais não podem se repetir (maiúsculas e minúsculas contam como iguais).";
const MAX_MATERIALS_MSG = `Máximo de ${MAX_SKILL_MATERIALS} materiais.`;

const materialSchema = z.object({
  label: z.string().regex(LABEL_RE, LABEL_MSG),
  dataUrl: z.string().min(1, "Imagem inválida."),
});

/**
 * No POST os textos opcionais são string (possivelmente vazia) ou ausência;
 * `null` é recusado — a S3 envia string vazia ou omite o campo. No PATCH,
 * `null` é aceito e limpa a coluna (ver `patchText`).
 */
function createText(max: number, label: string) {
  return z
    .string()
    .trim()
    .max(max, `${label} deve ter no máximo ${max} caracteres.`)
    .optional()
    .transform((value) => (value === undefined || value === "" ? null : value));
}

/** On PATCH, absence stays undefined (keep the column) while null/"" means clear it. */
function patchText(max: number, label: string) {
  return z
    .string()
    .trim()
    .max(max, `${label} deve ter no máximo ${max} caracteres.`)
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

export const createSkillSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Informe o nome da skill.")
      .max(40, "O nome deve ter no máximo 40 caracteres."),
    summary: z
      .string()
      .trim()
      .min(1, "Informe o resumo da skill.")
      .max(120, "O resumo deve ter no máximo 120 caracteres."),
    whenToUse: createText(200, "Quando usar"),
    howToUse: createText(200, "Como usar"),
    expectedOutput: createText(200, "Saída esperada"),
    outputType: z.enum(SKILL_OUTPUT_TYPES).default("image"),
    presetPrompt: createText(50000, "Prompt predefinido"),
    materials: z.array(materialSchema).max(MAX_SKILL_MATERIALS, MAX_MATERIALS_MSG).default([]),
    coverDataUrl: z.string().min(1, "Imagem de capa inválida.").optional(),
  })
  .refine((value) => hasUniqueLabels(value.materials), {
    message: DUPLICATE_LABEL_MSG,
    path: ["materials"],
  });

export const patchSkillSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Informe o nome da skill.")
      .max(40, "O nome deve ter no máximo 40 caracteres.")
      .optional(),
    summary: z
      .string()
      .trim()
      .min(1, "Informe o resumo da skill.")
      .max(120, "O resumo deve ter no máximo 120 caracteres.")
      .optional(),
    whenToUse: patchText(200, "Quando usar"),
    howToUse: patchText(200, "Como usar"),
    expectedOutput: patchText(200, "Saída esperada"),
    outputType: z.enum(SKILL_OUTPUT_TYPES).optional(),
    presetPrompt: patchText(50000, "Prompt predefinido"),
    keepMaterialIds: z.array(z.uuid()).optional(),
    materials: z.array(materialSchema).max(MAX_SKILL_MATERIALS, MAX_MATERIALS_MSG).optional(),
    coverDataUrl: z.string().min(1, "Imagem de capa inválida.").nullable().optional(),
  })
  .refine((value) => hasUniqueLabels(value.materials), {
    message: DUPLICATE_LABEL_MSG,
    path: ["materials"],
  });

export type SkillMaterialInput = z.infer<typeof materialSchema>;
export type CreateSkillInput = z.infer<typeof createSkillSchema>;
export type PatchSkillInput = z.infer<typeof patchSkillSchema>;
