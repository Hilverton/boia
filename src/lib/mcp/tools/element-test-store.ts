// Banco e Storage falsos dos testes de elemento: estado em memória, dono filtrado como o real, e
// cada chamada registrada em ordem. Só os testes importam este módulo.

import type { ElementImageRow, ElementRow } from "../../elements.ts";
import type { ParsedDataUrl } from "../../media-upload.ts";

import { readAllInBlocks } from "./element-list.ts";
import type { ElementImageInsert, ElementRowPatch, ElementStore, RowUpdateOutcome } from "./element-store.ts";

export const USER = "11111111-1111-4111-8111-111111111111";
export const OTHER = "22222222-2222-4222-8222-222222222222";
export const ELEMENT = "33333333-3333-4333-8333-333333333333";
export const OTHER_ELEMENT = "44444444-4444-4444-8444-444444444444";

/** PNG de 8 bytes (assinatura): passa na checagem de magic bytes, pequeno o bastante para teste. */
export const PNG_DATA_URL = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64")}`;

export function makeElement(overrides: Partial<ElementRow> = {}): ElementRow {
  return {
    id: ELEMENT,
    owner_id: USER,
    name: "Ana",
    version: "01",
    handle: "ana",
    trigger_tag: "@ana",
    kind: "personagem",
    status: "Sem status",
    description: null,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

/**
 * Imagem do elemento. O caminho no Storage segue o `element_id` (o padrão é `ELEMENT`), como o
 * upload real faz: `<userId>/<elementId>/<arquivo>`.
 */
export function makeImage(
  id: string,
  sortOrder: number,
  overrides: Partial<ElementImageRow> = {},
): ElementImageRow {
  const elementId = overrides.element_id ?? ELEMENT;
  return {
    id,
    element_id: elementId,
    storage_path: `${USER}/${elementId}/${id}.png`,
    thumb_path: null,
    is_cover: sortOrder === 0,
    sort_order: sortOrder,
    created_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

export type FakeCall = { method: string; args: unknown[] };

export type FakeOptions = {
  rows?: ElementRow[];
  images?: ElementImageRow[];
  /** Resposta fixa de `updateRow`, por exemplo `handle-taken`. */
  updateOutcome?: RowUpdateOutcome;
  /** Métodos que lançam, para testar falha de banco ou de Storage. */
  fail?: readonly string[];
  /** Caminhos devolvidos por `uploadImages`; padrão: um por imagem, sob a pasta do dono. */
  uploaded?: readonly string[];
  /**
   * Teto de linhas por resposta, como o `max-rows` do PostgREST (padrão 1000). Uma resposta nunca
   * passa dele, mesmo com `range` maior, e `listOwned` lê em blocos até esgotar.
   */
  maxRows?: number;
};

/** Cria o falso e devolve o estado (para conferir linhas e imagens), as chamadas e os caminhos removidos. */
export function createFakeStore(options: FakeOptions = {}) {
  const state = {
    rows: [...(options.rows ?? [makeElement()])],
    images: [...(options.images ?? [])],
    removedPaths: [] as string[],
    /** Cada bloco pedido por `listOwned`, como `[from, to]`, na ordem em que foram pedidos. */
    blockCalls: [] as Array<[number, number]>,
  };
  const maxRows = options.maxRows ?? 1000;
  const calls: FakeCall[] = [];
  const failing = new Set(options.fail ?? []);

  function record(method: string, args: unknown[]): void {
    calls.push({ method, args });
    if (failing.has(method)) throw new Error(`${method} falhou`);
  }

  const store: ElementStore = {
    async findOwned(userId, id) {
      record("findOwned", [userId, id]);
      return state.rows.find((row) => row.id === id && row.owner_id === userId) ?? null;
    },

    async listOwned(userId, filter) {
      record("listOwned", [userId, filter]);
      // Mesma ordem do adaptador real: created_at desc, id asc. Filtro antes, teto depois.
      const ordered = state.rows
        .filter(
          (row) =>
            row.owner_id === userId &&
            (filter.kind === undefined || row.kind === filter.kind) &&
            (filter.status === undefined || row.status === filter.status),
        )
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
      return readAllInBlocks(async (from, to) => {
        state.blockCalls.push([from, to]);
        return ordered.slice(from, Math.min(to + 1, from + maxRows));
      });
    },

    async listImages(elementIds) {
      record("listImages", [elementIds]);
      return state.images
        .filter((image) => elementIds.includes(image.element_id))
        .sort((a, b) => a.sort_order - b.sort_order);
    },

    async updateRow(userId, id, patch: ElementRowPatch) {
      record("updateRow", [userId, id, patch]);
      if (options.updateOutcome) return options.updateOutcome;
      const index = state.rows.findIndex((row) => row.id === id && row.owner_id === userId);
      if (index === -1) return { kind: "missing" };
      const row = { ...state.rows[index], ...patch } as ElementRow;
      state.rows[index] = row;
      return { kind: "ok", row };
    },

    async deleteRow(userId, id) {
      record("deleteRow", [userId, id]);
      state.rows = state.rows.filter((row) => !(row.id === id && row.owner_id === userId));
    },

    async uploadImages(userId, elementId, images: ParsedDataUrl[]) {
      record("uploadImages", [userId, elementId, images.length]);
      return options.uploaded
        ? [...options.uploaded]
        : images.map((_, index) => `${userId}/${elementId}/up-${index}.png`);
    },

    async insertImages(rows: ElementImageInsert[]) {
      record("insertImages", [rows]);
      const created = rows.map((row, index) =>
        makeImage(`new-${state.images.length + index}`, row.sort_order ?? 0, {
          element_id: row.element_id,
          storage_path: row.storage_path,
          is_cover: row.is_cover ?? false,
        }),
      );
      state.images.push(...created);
      return created;
    },

    async resetCovers(elementId) {
      record("resetCovers", [elementId]);
      state.images = state.images.map((image) =>
        image.element_id === elementId ? { ...image, is_cover: false } : image,
      );
    },

    async setSortOrder(elementId, imageId, sortOrder) {
      record("setSortOrder", [elementId, imageId, sortOrder]);
      state.images = state.images.map((image) =>
        image.element_id === elementId && image.id === imageId
          ? { ...image, sort_order: sortOrder }
          : image,
      );
    },

    async setCover(elementId, imageId) {
      record("setCover", [elementId, imageId]);
      state.images = state.images.map((image) =>
        image.element_id === elementId && image.id === imageId
          ? { ...image, is_cover: true }
          : image,
      );
    },

    async deleteImages(elementId, imageIds) {
      record("deleteImages", [elementId, imageIds]);
      state.images = state.images.filter(
        (image) => !(image.element_id === elementId && imageIds.includes(image.id)),
      );
    },

    async deleteImageRowsByPaths(elementId, paths) {
      record("deleteImageRowsByPaths", [elementId, paths]);
      state.images = state.images.filter(
        (image) => !(image.element_id === elementId && paths.includes(image.storage_path)),
      );
    },

    async removeObjects(userId, paths) {
      record("removeObjects", [userId, paths]);
      state.removedPaths.push(...paths.filter((path) => path.startsWith(`${userId}/`)));
    },

    async signPaths(userId, paths, ttlSeconds) {
      record("signPaths", [userId, paths, ttlSeconds]);
      return new Map(paths.map((path) => [path, `https://signed.test/${path}?ttl=${ttlSeconds}`]));
    },
  };

  return {
    store,
    state,
    calls,
    /** Só os nomes dos métodos, na ordem em que foram chamados. */
    methods: () => calls.map((call) => call.method),
  };
}
