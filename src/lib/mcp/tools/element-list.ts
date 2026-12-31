// Listagem de elementos do dono com filtros e paginação: `list_elements` no MCP. O texto de busca
// é comparado em JavaScript, com `includes` literal: nunca entra em filtro PostgREST, e `%`, `_` e
// `*` são só caracteres. Os filtros `kind` e `status` são enums validados e vão ao banco com `eq`.
// Sem `server-only`.

import {
  groupImagesByElement,
  toElementTag,
  type ElementRow,
} from "../../elements.ts";
import type { ElementTag } from "@/types";

import type { ElementKind, ElementStatus, ElementStore } from "./element-store.ts";

export type ElementListFilter = {
  kind?: ElementKind;
  status?: ElementStatus;
  /** Texto contido no nome ou no identificador, sem diferenciar maiúsculas. */
  query?: string;
};

export type ElementPageRequest = { limit: number; offset: number };

export type ElementPage = {
  elements: ElementTag[];
  /** Quantos elementos passam pelos filtros, antes da paginação. */
  total: number;
};

/**
 * Tamanho do bloco pedido ao banco. O teto de linhas do PostgREST pode ser menor (o padrão do
 * Supabase hospedado é 1000); a leitura não depende dele, ver `readAllInBlocks`.
 */
export const ELEMENT_READ_BLOCK = 1000;

/**
 * Lê todas as linhas de uma consulta em blocos com `range`. O servidor pode devolver menos que o
 * bloco pedido (teto de linhas), então o avanço usa o número de linhas recebidas, e só um bloco
 * vazio encerra a leitura. Um bloco curto não encerra: pode ser só o teto. Um bloco com mais linhas
 * que o pedido é resposta malformada e é recusado inteiro. Erro de busca propaga, sem resultado parcial.
 */
export async function readAllInBlocks<T>(
  fetchBlock: (from: number, to: number) => Promise<T[]>,
  blockSize: number = ELEMENT_READ_BLOCK,
): Promise<T[]> {
  if (!Number.isInteger(blockSize) || blockSize < 1) {
    throw new RangeError("blockSize deve ser um inteiro maior ou igual a 1.");
  }
  const all: T[] = [];
  let from = 0;
  for (;;) {
    const rows = await fetchBlock(from, from + blockSize - 1);
    if (rows.length > blockSize) {
      throw new Error("Bloco com mais linhas que o pedido.");
    }
    if (rows.length === 0) return all;
    all.push(...rows);
    from += rows.length;
  }
}

/**
 * Texto de busca normalizado: sem espaços nas pontas, sem um `@` inicial (só um) e em minúsculas.
 * `@` sozinho vira vazio, que não filtra.
 */
export function normalizeElementQuery(query: string | undefined): string {
  const trimmed = (query ?? "").trim();
  const bare = trimmed.startsWith("@") ? trimmed.slice(1).trim() : trimmed;
  return bare.toLowerCase();
}

/** Vazio (depois de `normalizeElementQuery`) não filtra. Caso contrário, precisa aparecer no nome ou no identificador. */
export function matchesElementQuery(
  row: Pick<ElementRow, "name" | "handle">,
  query: string | undefined,
): boolean {
  const needle = normalizeElementQuery(query);
  if (needle === "") return true;
  return row.name.toLowerCase().includes(needle) || row.handle.toLowerCase().includes(needle);
}

/**
 * Filtra, conta e pagina. As imagens e as URLs assinadas são buscadas só para a página pedida.
 * `total` vem depois dos filtros, então uma página vazia ainda informa quantos existem.
 */
export async function listElementPage(
  deps: { store: ElementStore; ttlSeconds: number },
  userId: string,
  filter: ElementListFilter,
  page: ElementPageRequest,
): Promise<ElementPage> {
  const { store } = deps;
  const scope: { kind?: ElementKind; status?: ElementStatus } = {};
  if (filter.kind !== undefined) scope.kind = filter.kind;
  if (filter.status !== undefined) scope.status = filter.status;

  const rows = await store.listOwned(userId, scope);
  const matched = rows.filter((row) => matchesElementQuery(row, filter.query));
  const slice = matched.slice(page.offset, page.offset + page.limit);
  if (slice.length === 0) return { elements: [], total: matched.length };

  const images = await store.listImages(slice.map((row) => row.id));
  const urls = await store.signPaths(
    userId,
    images.map((image) => image.storage_path),
    deps.ttlSeconds,
  );
  const grouped = groupImagesByElement(images);
  return {
    elements: slice.map((row) => toElementTag(row, grouped.get(row.id) ?? [], urls)),
    total: matched.length,
  };
}
