import "server-only";

import {
  ELEMENT_COLUMNS,
  ELEMENTS_SIGNED_URL_TTL_S,
  IMAGE_COLUMNS,
  removeElementObjects,
  signElementPaths,
  uploadElementImages,
  type ElementImageRow,
  type ElementRow,
} from "@/lib/elements";
import { loadAssetImages } from "@/lib/mcp/tools/element-assets";
import { readAllInBlocks } from "@/lib/mcp/tools/element-list";
import {
  deleteElement,
  type ElementDeleteOutcome,
} from "@/lib/mcp/tools/element-delete";
import {
  editElement,
  type ElementEditInput,
  type ElementEditOutcome,
} from "@/lib/mcp/tools/element-update";
import type { ElementStore, RowUpdateOutcome } from "@/lib/mcp/tools/element-store";
import { createAdminClient } from "@/lib/supabase/admin";

// Adaptador de banco e Storage das regras de elemento. As decisões (ordem, limites, erros) ficam
// em `src/lib/mcp/tools/element-*.ts`, que roda em `node --test`; aqui só há chamadas ao Supabase
// admin e ao Storage. Dono é sempre filtrado nas consultas e nas escritas.

function isUniqueViolation(error: unknown): boolean {
  return !!error && typeof error === "object" && (error as { code?: unknown }).code === "23505";
}

/** Implementação real de `ElementStore`, com um cliente admin por chamada de serviço. */
export function elementStore(): ElementStore {
  const admin = createAdminClient();
  return {
    async findOwned(userId, id) {
      const { data, error } = await admin
        .from("elements")
        .select(ELEMENT_COLUMNS)
        .eq("id", id)
        .eq("owner_id", userId)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as ElementRow | null;
    },

    // Lê em blocos com range até esgotar, sem depender do teto de linhas do PostgREST. A ordem
    // (created_at desc, id asc) é total, então um mesmo elemento não cai em dois blocos.
    listOwned(userId, filter) {
      return readAllInBlocks(async (from, to) => {
        let query = admin.from("elements").select(ELEMENT_COLUMNS).eq("owner_id", userId);
        if (filter.kind !== undefined) query = query.eq("kind", filter.kind);
        if (filter.status !== undefined) query = query.eq("status", filter.status);
        const { data, error } = await query
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to);
        if (error) throw error;
        return (data ?? []) as ElementRow[];
      });
    },

    async listImages(elementIds) {
      const { data, error } = await admin
        .from("element_images")
        .select(IMAGE_COLUMNS)
        .in("element_id", [...elementIds])
        .order("sort_order", { ascending: true });
      if (error) throw error;
      return (data ?? []) as ElementImageRow[];
    },

    async updateRow(userId, id, patch): Promise<RowUpdateOutcome> {
      const { data, error } = await admin
        .from("elements")
        .update(patch)
        .eq("id", id)
        .eq("owner_id", userId)
        .select(ELEMENT_COLUMNS)
        .maybeSingle();
      if (error) {
        if (isUniqueViolation(error)) return { kind: "handle-taken" };
        throw error;
      }
      if (!data) return { kind: "missing" };
      return { kind: "ok", row: data as ElementRow };
    },

    async deleteRow(userId, id) {
      const { error } = await admin
        .from("elements")
        .delete()
        .eq("id", id)
        .eq("owner_id", userId);
      if (error) throw error;
    },

    uploadImages(userId, elementId, images) {
      return uploadElementImages(userId, elementId, images);
    },

    async insertImages(rows) {
      const { data, error } = await admin.from("element_images").insert(rows).select(IMAGE_COLUMNS);
      if (error) throw error;
      return (data ?? []) as ElementImageRow[];
    },

    async resetCovers(elementId) {
      const { error } = await admin
        .from("element_images")
        .update({ is_cover: false })
        .eq("element_id", elementId);
      if (error) throw error;
    },

    async setSortOrder(elementId, imageId, sortOrder) {
      const { error } = await admin
        .from("element_images")
        .update({ sort_order: sortOrder })
        .eq("id", imageId)
        .eq("element_id", elementId);
      if (error) throw error;
    },

    async setCover(elementId, imageId) {
      const { error } = await admin
        .from("element_images")
        .update({ is_cover: true })
        .eq("id", imageId)
        .eq("element_id", elementId);
      if (error) throw error;
    },

    async deleteImages(elementId, imageIds) {
      const { error } = await admin
        .from("element_images")
        .delete()
        .eq("element_id", elementId)
        .in("id", [...imageIds]);
      if (error) throw error;
    },

    async deleteImageRowsByPaths(elementId, paths) {
      const { error } = await admin
        .from("element_images")
        .delete()
        .eq("element_id", elementId)
        .in("storage_path", [...paths]);
      if (error) throw error;
    },

    async removeObjects(userId, paths) {
      await removeElementObjects([...paths], userId);
    },

    signPaths(userId, paths, ttlSeconds) {
      return signElementPaths(userId, [...paths], ttlSeconds);
    },
  };
}

/** Edição usada pela rota web: imagens em data URL, sem `strictImageIds` nem `addAssetIds`. */
export function updateElementOf(userId: string, input: ElementEditInput): Promise<ElementEditOutcome> {
  return editElement(
    { store: elementStore(), loadAssetImages, ttlSeconds: ELEMENTS_SIGNED_URL_TTL_S },
    userId,
    input,
  );
}

/** Exclusão usada pela rota web (sem confirmação de identificador). */
export function deleteElementOf(userId: string, id: string): Promise<ElementDeleteOutcome> {
  return deleteElement({ store: elementStore() }, userId, id);
}
