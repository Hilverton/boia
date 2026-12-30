// Lógica pura das ferramentas MCP: validação de paginação e escopo, filtros e
// montagem de respostas. Sem `server-only` e sem I/O, para rodar em `node --test`.

import { classifyHandles, type MediaCounts } from "../../media-tags.ts";
import { extractHandles } from "../../runware/prompt-refs.ts";
import { toUiModel, type UiModel } from "../../runware/model-adapter.ts";
import type { RunwareModel, UploadItem } from "../../../types/index.ts";

export const DEFAULT_LIMIT = 50;

/** Intervalo entre consultas de `get_generation` com `wait`, e o tempo total da espera. */
export const WAIT_STEP_MS = 4_000;
export const WAIT_LIMIT_MS = 50_000;

/** Mesmos valores aceitos por `src/app/api/runware/models/route.ts` (padrão `live`). */
export const MODEL_STATUSES = ["live", "deprecated", "coming-soon", "all"] as const;
export type ModelStatusFilter = (typeof MODEL_STATUSES)[number];

export type PageInput = { limit?: number; offset?: number };
export type PageParse =
  | { ok: true; limit: number; offset: number }
  | { ok: false; message: string };

/** Valida limit/offset. Fora de faixa é erro, não correção silenciosa. */
export function parsePage(input: PageInput, maxLimit: number): PageParse {
  const limit = input.limit ?? DEFAULT_LIMIT;
  const offset = input.offset ?? 0;
  if (!Number.isInteger(limit) || limit < 1 || limit > maxLimit) {
    return { ok: false, message: `limit deve ser um inteiro entre 1 e ${maxLimit}.` };
  }
  if (!Number.isInteger(offset) || offset < 0) {
    return { ok: false, message: "offset deve ser um inteiro maior ou igual a 0." };
  }
  return { ok: true, limit, offset };
}

export type ModelFilter = { type?: "image" | "video"; query?: string };

/** Filtra por tipo (imagem/vídeo) e por texto no nome ou id, sem diferenciar maiúsculas. */
export function filterModels(models: readonly UiModel[], filter: ModelFilter): UiModel[] {
  const query = filter.query?.trim().toLowerCase() ?? "";
  return models.filter(
    (model) =>
      (filter.type === undefined || model.type === filter.type) &&
      (query === "" ||
        model.name.toLowerCase().includes(query) ||
        model.id.toLowerCase().includes(query)),
  );
}

export type ScopeCheck = { ok: true } | { ok: false; message: string };

/** Escopos de `list_assets`: a galeria (padrão), os uploads do usuário, ou os dois juntos. */
export const ASSET_SCOPES = ["gallery", "uploads", "all"] as const;
export type AssetScope = (typeof ASSET_SCOPES)[number];

/** Aceita ausente e os três escopos exatos (minúsculas). Qualquer outro valor é erro. */
export function checkAssetScope(scope: string | undefined): ScopeCheck {
  if (scope === undefined || (ASSET_SCOPES as readonly string[]).includes(scope)) {
    return { ok: true };
  }
  return {
    ok: false,
    message: `Escopo "${scope}" não é suportado: use "gallery" (padrão), "uploads" ou "all".`,
  };
}

/** Escopo efetivo: ausente vira `gallery`. Só deve ser chamada depois de `checkAssetScope`. */
export function resolveAssetScope(scope: string | undefined): AssetScope {
  return scope === undefined ? "gallery" : (scope as AssetScope);
}

/** Uploads não pertencem a projetos: `projectId` só vale com o escopo `gallery`. */
export function checkScopeProject(scope: AssetScope, projectId: string | undefined): ScopeCheck {
  if (projectId === undefined || scope === "gallery") return { ok: true };
  return {
    ok: false,
    message: `Escopo "${scope}" não aceita projectId: uploads não pertencem a projetos. Use scope "gallery" para filtrar por projeto.`,
  };
}

/** Junta listas já ordenadas por `createdAt` desc, em ordem estável (empates ficam na ordem de entrada). */
export function mergeNewestFirst<T extends { createdAt: string }>(
  ...lists: ReadonlyArray<ReadonlyArray<T>>
): T[] {
  const time = (item: T) => {
    const value = Date.parse(item.createdAt);
    return Number.isNaN(value) ? 0 : value;
  };
  return lists.flat().sort((a, b) => time(b) - time(a));
}

export type UploadAsset = {
  assetId: string;
  kind: UploadItem["kind"];
  label: string;
  url: string;
  mimeType: string;
  createdAt: string;
  durationSeconds?: number;
};

/** Item de upload para `list_assets`: o id do upload vira `assetId`. */
export function toUploadAsset(item: UploadItem): UploadAsset {
  const asset: UploadAsset = {
    assetId: item.id,
    kind: item.kind,
    label: item.label,
    url: item.url,
    mimeType: item.mimeType,
    createdAt: item.createdAt,
  };
  if (item.durationSeconds !== undefined) asset.durationSeconds = item.durationSeconds;
  return asset;
}

/**
 * Próximo intervalo de espera de `get_generation` com `wait`, dado o tempo já gasto. Devolve null
 * quando mais uma consulta passaria de WAIT_LIMIT_MS: a espera para ali, com o estado atual.
 */
export function nextWaitDelay(elapsedMs: number): number | null {
  return elapsedMs + WAIT_STEP_MS > WAIT_LIMIT_MS ? null : WAIT_STEP_MS;
}

/** Une listas de resoluções mantendo a ordem de aparição e sem repetir valores. */
export function mergeResolutions(...lists: readonly (readonly string[])[]): string[] {
  const seen = new Set<string>();
  for (const list of lists) {
    for (const value of list) {
      if (value.trim() !== "") seen.add(value);
    }
  }
  return [...seen];
}

/** Remove ids repetidos mantendo a primeira ocorrência. */
export function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

/** Sem anexos: `estimate` não recebe referências, então nenhuma tag conta como mídia. */
const NO_ATTACHMENTS: MediaCounts = { image: 0, video: 0, audio: 0 };

/**
 * As tags de elemento de um prompt, com a extração e a classificação que a geração usa
 * (`extractHandles` e `classifyHandles`). Sem anexos, toda `@tag` é uma tag de elemento.
 */
export function elementTagsOf(prompt: string): string[] {
  return classifyHandles(extractHandles(prompt), NO_ATTACHMENTS, new Set()).elements;
}

/**
 * As tags sem elemento correspondente do usuário, na ordem do prompt. A comparação é exata, como a
 * da geração. `owned` são os handles de elementos do próprio usuário entre `tags`.
 */
export function missingTagsOf(tags: readonly string[], owned: ReadonlySet<string>): string[] {
  return tags.filter((tag) => !owned.has(tag));
}

/** Mantém só as entradas com o status pedido. `all` mantém todas; o padrão é `live`. */
export function filterCatalogByStatus<T extends { status: string }>(
  entries: readonly T[],
  status: ModelStatusFilter = "live",
): T[] {
  return status === "all" ? [...entries] : entries.filter((entry) => entry.status === status);
}

/**
 * Seleção de modelos para `list_models`: filtra por status ANTES da conversão para a UI,
 * depois aplica tipo e texto. O total e a paginação contam só o que sobra aqui.
 */
export function selectModels(
  catalog: readonly RunwareModel[],
  filter: ModelFilter & { status?: ModelStatusFilter },
): UiModel[] {
  const live = filterCatalogByStatus(catalog, filter.status ?? "live");
  const models = live
    .map((entry) => toUiModel(entry))
    .filter((model): model is UiModel => model !== null);
  return filterModels(models, filter);
}

/**
 * Roda `fn` sobre `items` em lotes de no máximo `size` chamadas concorrentes.
 * O lote seguinte só começa quando o anterior termina. O resultado mantém a ordem da entrada.
 */
export async function mapInBatches<T, R>(
  items: readonly T[],
  size: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  if (!Number.isInteger(size) || size < 1) {
    throw new RangeError("size deve ser um inteiro maior ou igual a 1.");
  }
  const results: R[] = [];
  for (let start = 0; start < items.length; start += size) {
    const batch = items.slice(start, start + size);
    const batchResults = await Promise.all(batch.map((item) => fn(item)));
    results.push(...batchResults);
  }
  return results;
}
