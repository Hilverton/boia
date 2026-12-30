// Contrato de banco e Storage da edição, exclusão e listagem de elementos. A implementação real
// (Supabase admin + Storage) fica em `src/lib/services/elements.ts`; os testes usam um falso.
// Sem `server-only`: este módulo roda em `node --test`.
//
// Todo método recebe o `userId` quando o acesso é por dono. Erro de banco é lançado; quem chama
// decide a mensagem.

import type { Database } from "@/types/database.types";

import type { ELEMENT_KINDS, ELEMENT_STATUSES, ElementImageRow, ElementRow } from "../../elements.ts";
import type { ParsedDataUrl } from "../../media-upload.ts";

export type ElementKind = (typeof ELEMENT_KINDS)[number];
export type ElementStatus = (typeof ELEMENT_STATUSES)[number];

export type ElementRowPatch = Database["public"]["Tables"]["elements"]["Update"];
export type ElementImageInsert = Database["public"]["Tables"]["element_images"]["Insert"];

/**
 * Resultado da escrita da linha do elemento. `handle-taken` é a violação de unicidade do
 * identificador; `missing` é linha inexistente ou de outro dono (mesma resposta para os dois).
 */
export type RowUpdateOutcome =
  | { kind: "ok"; row: ElementRow }
  | { kind: "missing" }
  | { kind: "handle-taken" };

export interface ElementStore {
  /** O elemento com este id, se for do dono; null para inexistente e para de outro dono. */
  findOwned(userId: string, id: string): Promise<ElementRow | null>;
  /** Elementos do dono, do mais novo para o mais antigo. Sem filtro quando a chave não existe. */
  listOwned(
    userId: string,
    filter: { kind?: ElementKind; status?: ElementStatus },
  ): Promise<ElementRow[]>;
  /** Imagens dos elementos, em ordem de `sort_order`. */
  listImages(elementIds: readonly string[]): Promise<ElementImageRow[]>;
  /** Atualiza a linha do dono. Violação de unicidade do identificador vira `handle-taken`. */
  updateRow(userId: string, id: string, patch: ElementRowPatch): Promise<RowUpdateOutcome>;
  /** Apaga a linha do elemento do dono. As imagens somem em cascata no banco. */
  deleteRow(userId: string, id: string): Promise<void>;
  /** Envia as imagens para o Storage e devolve os caminhos, na ordem recebida. */
  uploadImages(userId: string, elementId: string, images: ParsedDataUrl[]): Promise<string[]>;
  insertImages(rows: ElementImageInsert[]): Promise<ElementImageRow[]>;
  resetCovers(elementId: string): Promise<void>;
  setSortOrder(elementId: string, imageId: string, sortOrder: number): Promise<void>;
  setCover(elementId: string, imageId: string): Promise<void>;
  deleteImages(elementId: string, imageIds: readonly string[]): Promise<void>;
  deleteImageRowsByPaths(elementId: string, paths: readonly string[]): Promise<void>;
  /** Remove objetos do Storage; só caminhos sob a pasta do dono. Erro de Storage é só registrado. */
  removeObjects(userId: string, paths: readonly string[]): Promise<void>;
  /** Assina caminhos em lote; caminhos fora da pasta do dono não são assinados. */
  signPaths(
    userId: string,
    paths: readonly string[],
    ttlSeconds: number,
  ): Promise<Map<string, string>>;
}
