// Regras puras da tela de Skills (sem React e sem rede), para poderem ser
// testadas com `node --test`. O backend valida de novo no servidor.

export const SKILL_NAME_MAX = 40;
export const SKILL_SUMMARY_MAX = 120;
export const SKILL_TEXT_MAX = 200;
export const SKILL_PROMPT_MAX = 50000;
export const SKILL_MATERIALS_MAX = 9;

export const SKILL_LABEL_RE = /^[A-Za-z][A-Za-z0-9_]{0,19}$/;

/** Label padrão de um material: Image1, Image2… */
export function defaultMaterialLabel(index: number): string {
  return `Image${index + 1}`;
}

/**
 * Primeiro `Image<n>` livre entre os rótulos já usados (mantidos e novos).
 * O número começa em 1 e o rótulo não colide com nenhum existente, sem
 * diferenciar caixa.
 */
export function nextFreeMaterialLabel(usedLabels: string[]): string {
  const used = new Set(usedLabels.map((label) => label.toLowerCase()));
  let index = 1;
  while (used.has(`image${index}`)) index += 1;
  return `Image${index}`;
}

/**
 * Rótulos de um lote de imagens novas: `count` rótulos distintos, sem
 * colidir com os já usados nem entre si. Cada rótulo atribuído entra na
 * lista, então um lote de 3 numa skill nova vira Image1, Image2, Image3.
 */
export function assignNewLabels(used: string[], count: number): string[] {
  const taken = new Set(used.map((label) => label.toLowerCase()));
  const labels: string[] = [];
  for (let index = 0; index < count; index += 1) {
    let number = 1;
    while (taken.has(`image${number}`)) number += 1;
    const label = `Image${number}`;
    taken.add(label.toLowerCase());
    labels.push(label);
  }
  return labels;
}

/** Um material novo: o rótulo escolhido e a imagem (data URL) correspondente. */
export interface PickedMaterial {
  label: string;
  dataUrl: string;
}

/**
 * Fusão do que o seletor devolveu com os materiais novos que já estão no
 * formulário.
 *
 * Regras:
 * - Os `existing` (os materiais novos já no formulário, com o rótulo que o
 *   usuário pode ter editado) são **preservados**: os que continuam na lista
 *   mantêm o rótulo e a ordem, e a data URL é atualizada pela posição.
 * - O que chegou agora (as `pickedUrls` além dos `existing`) recebe rótulos
 *   novos, calculados com `assignNewLabels` a partir dos rótulos mantidos e
 *   dos já existentes.
 * - Remoção (o seletor devolve uma lista menor): os itens que sobram mantêm o
 *   rótulo deles. A identidade de um material novo é a **data URL**: o rótulo
 *   segue com a imagem, então quem foi removido no meio não desloca os
 *   rótulos dos que ficaram. Quando a imagem de uma posição foi trocada por
 *   outra, o rótulo segue com a posição (é o que o usuário digitou).
 */
export function mergePickedMaterials(
  existing: PickedMaterial[],
  pickedUrls: string[],
  keptLabels: string[],
): PickedMaterial[] {
  const merged: PickedMaterial[] = [];

  // The materials already in the form come first, in the same order. The label
  // follows the image (data URL); when the image at that position changed, the
  // label stays with the position.
  const surviving = new Set<string>();
  for (const [index, material] of existing.entries()) {
    const url = pickedUrls[index];
    if (url === undefined) continue; // removed by the user
    const sameImage = url === material.dataUrl;
    const label = sameImage
      ? material.label
      : (existing.find((other) => other.dataUrl === url)?.label ?? material.label);
    merged.push({ label, dataUrl: url });
    surviving.add(label.toLowerCase());
  }

  // What arrived now is labelled with the first free Image<n>. The labels the
  // user gave to the removed materials are free again: their material is gone.
  const used = new Set(keptLabels.map((label) => label.toLowerCase()));
  for (const label of surviving) used.add(label);
  const addedUrls = pickedUrls.slice(existing.length);
  const labels = assignNewLabels([...used], addedUrls.length);
  for (const [index, url] of addedUrls.entries()) {
    merged.push({ label: labels[index], dataUrl: url });
  }

  return merged;
}

/** Rótulo inválido: não começa por letra, tem caractere fora de [A-Za-z0-9_] ou passa de 20. */
export function isValidMaterialLabel(label: string): boolean {
  return SKILL_LABEL_RE.test(label);
}

/** Primeiro rótulo repetido (sem diferenciar caixa), ou null. */
export function findRepeatedLabel(labels: string[]): string | null {
  const seen = new Set<string>();
  for (const label of labels) {
    const key = label.toLowerCase();
    if (seen.has(key)) return label;
    seen.add(key);
  }
  return null;
}

/** Contador "n/max" dos campos de texto. */
export function counterText(value: string, max: number): string {
  return `${value.length}/${max}`;
}

/** Campos de texto que passaram do limite (o backend recusaria com 400). */
export function overlongFields(values: {
  name: string;
  summary: string;
  whenToUse: string;
  howToUse: string;
  expectedOutput: string;
  presetPrompt: string;
}): string[] {
  const over: string[] = [];
  if (values.name.length > SKILL_NAME_MAX) over.push("name");
  if (values.summary.length > SKILL_SUMMARY_MAX) over.push("summary");
  if (values.whenToUse.length > SKILL_TEXT_MAX) over.push("whenToUse");
  if (values.howToUse.length > SKILL_TEXT_MAX) over.push("howToUse");
  if (values.expectedOutput.length > SKILL_TEXT_MAX) over.push("expectedOutput");
  if (values.presetPrompt.length > SKILL_PROMPT_MAX) over.push("presetPrompt");
  return over;
}

/** Texto vazio vira null; o POST do backend recusa null, então o campo é omitido. */
export function emptyToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : value;
}

export type SkillPayload = {
  name: string;
  summary: string;
  whenToUse?: string | null;
  howToUse?: string | null;
  expectedOutput?: string | null;
  presetPrompt?: string | null;
  outputType: "image" | "video";
  materials: { label: string; dataUrl: string }[];
  coverDataUrl?: string | null;
};

/** Body of a PATCH: the empty optionals carry null so the column is cleared. */
export type SkillPatchPayload = SkillPayload & {
  keepMaterialIds: string[];
};

/**
 * Corpo do POST/PATCH: os campos opcionais vazios são omitidos (o backend
 * transforma string vazia em null e rejeita null no POST).
 */
export function toSkillPayload(input: {
  name: string;
  summary: string;
  whenToUse: string;
  howToUse: string;
  expectedOutput: string;
  presetPrompt: string;
  outputType: "image" | "video";
  materials: { label: string; dataUrl: string }[];
  coverDataUrl?: string | null;
}): SkillPayload {
  const payload: SkillPayload = {
    name: input.name.trim(),
    summary: input.summary.trim(),
    outputType: input.outputType,
    materials: input.materials.map((material) => ({
      label: material.label,
      dataUrl: material.dataUrl,
    })),
  };

  const whenToUse = emptyToNull(input.whenToUse);
  if (whenToUse !== null) payload.whenToUse = whenToUse;
  const howToUse = emptyToNull(input.howToUse);
  if (howToUse !== null) payload.howToUse = howToUse;
  const expectedOutput = emptyToNull(input.expectedOutput);
  if (expectedOutput !== null) payload.expectedOutput = expectedOutput;
  const presetPrompt = emptyToNull(input.presetPrompt);
  if (presetPrompt !== null) payload.presetPrompt = presetPrompt;

  if (typeof input.coverDataUrl === "string" && input.coverDataUrl !== "") {
    payload.coverDataUrl = input.coverDataUrl;
  }
  return payload;
}

/**
 * Corpo do PATCH: além dos textos, os materiais mantidos vão por id
 * (`keepMaterialIds`) e os novos por `{label, dataUrl}`.
 *
 * Diferente do POST, os opcionais vazios **vão** no corpo: no PATCH a
 * ausência significa "manter", então campo vazio precisa chegar como `null`
 * para limpar a coluna. A capa removida chega como `coverDataUrl: null`.
 */
export function toSkillPatchPayload(input: {
  name: string;
  summary: string;
  whenToUse: string;
  howToUse: string;
  expectedOutput: string;
  presetPrompt: string;
  outputType: "image" | "video";
  keptMaterialIds: string[];
  newMaterials: { label: string; dataUrl: string }[];
  coverDataUrl?: string | null;
}): SkillPatchPayload {
  const payload: SkillPatchPayload = {
    name: input.name.trim(),
    summary: input.summary.trim(),
    outputType: input.outputType,
    materials: input.newMaterials.map((material) => ({
      label: material.label,
      dataUrl: material.dataUrl,
    })),
    keepMaterialIds: input.keptMaterialIds,
    // Empty optional text clears the column: null, not "keep the old value".
    whenToUse: emptyToNull(input.whenToUse),
    howToUse: emptyToNull(input.howToUse),
    expectedOutput: emptyToNull(input.expectedOutput),
    presetPrompt: emptyToNull(input.presetPrompt),
  };

  if (typeof input.coverDataUrl === "string" && input.coverDataUrl !== "") {
    payload.coverDataUrl = input.coverDataUrl;
  } else if (input.coverDataUrl === null) {
    // The cover was removed: the route clears the column.
    payload.coverDataUrl = null;
  }

  return payload;
}
