// Aplicação de skills no composer (D1=A: preset determinístico, sem LLM).
// Toda a decisão relevante acontece aqui, de forma pura e testável; o composer
// só cuida de baixar os materiais e de atualizar o estado da interface.

import type { Skill } from "@/types";

import type { Locale } from "../i18n/config.ts";
import { skillApplyMessages } from "../i18n/messages/app-lib-skill-apply.ts";

export interface SkillPlan {
  prompt: string;
  mode: "image" | "video";
  materials: { label: string; url: string }[];
}

/** Rótulo do material (ex.: `Image1`) -> posição do anexo correspondente (1-based). */
export type LabelToAttachmentIndex = Readonly<Record<string, number>>;

/** Parte determinística de aplicar uma skill: prompt, tipo de saída e materiais ordenados. */
export function applySkillPlan(skill: Skill): SkillPlan {
  return {
    prompt: skill.presetPrompt ?? "",
    mode: skill.outputType,
    materials: [...skill.materials]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((material) => ({ label: material.label, url: material.url })),
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Troca `@<rótulo do material>` por `image <índice do anexo>` no prompt da skill.
 *
 * A referência emitida é texto natural **sem `@`**: é o que o handle-parser do
 * modelo (`extractHandles`, em `lib/runware/prompt-refs.ts`) não lê como handle de
 * elemento, então o material da skill não colide com um `@handle` do usuário.
 * Modelos de convenção `atImage` recebem a legenda dos anexos do servidor
 * (`describeAttachments` em `prompt-refs.ts`), que numera as imagens anexadas
 * a partir de 1 — o mesmo índice usado aqui.
 *
 * A correspondência é adaptada de `replaceHandle`: mesma proteção de `\w` antes
 * do `@` e de caractere de handle depois, agora com `i` porque os rótulos são
 * únicos ignorando maiúsculas (ver skills-validation.ts).
 *
 * Apenas os rótulos presentes no mapa são reescritos. Dentro de um apply o rótulo
 * da skill vence um `@handle` de elemento com o mesmo nome — mas somente para os
 * rótulos daquela skill; handles de elementos de outros nomes ficam intactos.
 */
export function rewriteMaterialRefs(
  prompt: string,
  labelToAttachmentIndex: LabelToAttachmentIndex,
): string {
  if (prompt.length === 0) return prompt;

  const byLabel = new Map<string, number>();
  for (const [label, index] of Object.entries(labelToAttachmentIndex)) {
    if (label.length === 0 || !Number.isInteger(index) || index < 1) continue;
    byLabel.set(label.toLowerCase(), index);
  }
  if (byLabel.size === 0) return prompt;

  // Rótulos mais longos primeiro: um prefixo de outro rótulo não pode vencer.
  const labels = [...byLabel.keys()].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(
    `(?<!\\w)@(${labels.map(escapeRegExp).join("|")})(?![A-Za-z0-9_-])`,
    "gi",
  );
  return prompt.replace(pattern, (_match, label: string) => {
    const index = byLabel.get(label.toLowerCase());
    return index === undefined ? _match : `image ${index}`;
  });
}

/**
 * Decide se uma skill pendente deve ser aplicada agora.
 *
 * O composer consome uma skill por vez: o valor pendente é aplicado uma única
 * vez e o pai é avisado (`onPendingSkillConsumed`). O mesmo padrão de
 * `pendingMention`/`consumedMention`: enquanto o pai não limpar o valor, a
 * mesma skill não é aplicada de novo; quando ele limpa, a próxima chegada da
 * mesma skill é um pedido novo.
 *
 * `consumed` é o id da última skill aplicada (null quando nenhuma foi).
 */
export function shouldConsumeSkill(input: {
  pending: Skill | null;
  consumed: string | null;
}): boolean {
  if (!input.pending) return false;
  return input.pending.id !== input.consumed;
}

/** Um material baixado, com o id do anexo no pool e o rótulo do material. */
export interface DownloadedMaterial {
  /** Id do item no pool de anexos do composer. */
  id: string;
  /** Rótulo do material na skill (ex.: `Image1`). */
  label: string;
}

/**
 * Calcula o índice de anexo de cada material baixado.
 *
 * O índice é 1-based e conta a partir dos anexos que já estavam no composer
 * antes da skill: o material que virou o primeiro anexo novo é `antes + 1`.
 * Um material que o modelo recusou (limite de contagem ou de bytes) não entra
 * no mapa, porque não existe a imagem correspondente.
 */
export function buildLabelIndex(input: {
  /** Anexos que já estavam anexados antes de aplicar a skill. */
  beforeIds: readonly string[];
  /** Anexos que ficaram anexados depois de aplicar a skill. */
  afterIds: readonly string[];
  /** Materiais baixados nesta aplicação, na ordem em que foram baixados. */
  downloaded: readonly DownloadedMaterial[];
}): LabelToAttachmentIndex {
  const before = new Set(input.beforeIds);
  const added = input.afterIds.filter((id) => !before.has(id));
  const index: Record<string, number> = {};
  for (const { id, label } of input.downloaded) {
    const position = added.indexOf(id);
    if (position >= 0) index[label] = input.beforeIds.length + position + 1;
  }
  return index;
}

/**
 * Decide se uma aplicação de skill ainda vale a pena: o `id` corrente é o
 * último pedido, então um apply anterior (descarte pelo `id`) foi substituído.
 */
export function isCurrentApply(id: number, currentId: number): boolean {
  return id === currentId;
}

/**
 * Decide se os materiais da skill podem ser anexados.
 *
 * O `canAttach` do composer vem do schema do modelo efetivo **do modo
 * atual**. Quando a skill troca de modo, esse schema é o do modelo de origem,
 * e não do destino: decidir por ele descartaria materiais de uma skill de
 * imagem aplicada no modo vídeo (o modelo de vídeo pode não ter
 * `referenceImages` sem que isso diga algo sobre o modelo de imagem).
 *
 * Só há resposta quando o modo **não** muda e o schema do modelo efetivo já
 * carregou. Nos outros casos os materiais são anexados (limite genérico) e é
 * o `handleSubmit` que avisa, se o modelo escolhido não aceitar referências.
 */
export function shouldAttachMaterials(input: {
  /** O schema do modelo efetivo já carregou. */
  schemaLoaded: boolean;
  /** O modelo efetivo declara a entrada de imagens de referência. */
  canAttach: boolean;
  /** A skill troca o modo do composer (o schema em mãos é o do modo de origem). */
  modeChanges: boolean;
}): boolean {
  if (input.modeChanges) return true;
  if (!input.schemaLoaded) return true;
  return input.canAttach;
}

/**
 * Os anexos que já estavam no composer antes da skill que está sendo
 * aplicada, sem os materiais da skill anterior (que são desfeitos antes).
 */
export function baseAttachmentIds(input: {
  /** Anexos capturados no snapshot, com os da skill anterior ainda dentro. */
  snapshotIds: readonly string[];
  /** Os materiais que a skill anterior adicionou e que serão removidos. */
  previousAddedIds: readonly string[];
}): string[] {
  return removeAddedIds(input.snapshotIds, input.previousAddedIds);
}

/**
 * O estado de desfazer da skill que está sendo aplicada.
 *
 * Quando já havia uma skill aplicada, o ✕ deve voltar ao estado de **antes da
 * primeira skill** — o prompt e o modo que a primeira skill sobrescreveu —
 * e não ao prompt e ao modo que a primeira skill instalou.
 */
export function nextUndoState<M>(input: {
  /** O estado de desfazer da skill anterior, se houver. */
  previous: { prompt: string; mode: M; addedIds: string[] } | null;
  /** O prompt e o modo capturados no snapshot desta aplicação. */
  snapshot: { prompt: string; mode: M };
}): { prompt: string; mode: M; addedIds: string[] } {
  if (input.previous) {
    return {
      prompt: input.previous.prompt,
      mode: input.previous.mode,
      addedIds: [],
    };
  }
  return { prompt: input.snapshot.prompt, mode: input.snapshot.mode, addedIds: [] };
}

/**
 * O aviso de anexos acima do limite do modelo.
 *
 * O `handleSubmit` corta os anexos que passam do limite do modelo, mas o
 * prompt continua citando `image N` para imagens que não serão enviadas. Em
 * vez de cortar em silêncio, a geração é bloqueada e o usuário é avisado.
 *
 * Devolve `null` quando não há excesso (nada a avisar).
 */
export function attachmentOverflow(
  input: {
    /** Quantas imagens de referência estão anexadas. */
    count: number;
    /** Quantas o modelo aceita. */
    limit: number;
  },
  locale: Locale = "pt-BR",
): string | null {
  if (input.count <= input.limit) return null;
  const t = skillApplyMessages[locale];
  return t.overflow(t.imageCount(input.limit), input.count - input.limit);
}

/**
 * Anexos que o desfazer deve remover: só os que a skill adicionou, sem tocar
 * nos que o usuário já tinha nem nos que ele colocou depois.
 */
export function removeAddedIds(
  currentIds: readonly string[],
  addedIds: readonly string[],
): string[] {
  const added = new Set(addedIds);
  return currentIds.filter((id) => !added.has(id));
}
