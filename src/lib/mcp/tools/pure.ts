// Lógica pura das ferramentas MCP: validação de paginação e escopo, filtros e
// montagem de respostas. Sem `server-only` e sem I/O, para rodar em `node --test`.

import { toUiModel, type UiModel } from "../../runware/model-adapter.ts";
import type { RunwareModel } from "../../../types/index.ts";

export const DEFAULT_LIMIT = 50;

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

/** `list_assets` só tem o escopo `gallery`. Os outros escopos não existem no Palette Studio. */
export function checkAssetScope(scope: string | undefined): ScopeCheck {
  if (scope === undefined || scope === "gallery") return { ok: true };
  return {
    ok: false,
    message: `Escopo "${scope}" não é suportado: use "gallery", o único escopo disponível.`,
  };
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
