// Edição de elemento: `update_element` no MCP e PATCH de `/api/elements/[id]`. A sequência é a
// mesma nas duas: conferências, escrita da linha, depois as imagens, com limpeza se algo falhar.
// As diferenças ficam só na entrada: `strictImageIds` e `addAssetIds` são do MCP.
// Decisão pura + store injetável, como `asset-update.ts`. Sem `server-only`.

import {
  groupImagesByElement,
  isValidHandle,
  MAX_ELEMENT_IMAGES,
  prepareImages,
  toElementTag,
  type ElementImageRow,
  type ElementRow,
} from "../../elements.ts";
import type { ParsedDataUrl } from "../../media-upload.ts";
import { logError } from "../../safe-log.ts";
import type { ElementTag } from "@/types";

import type { AssetImagesOutcome } from "./element-assets.ts";
import type {
  ElementKind,
  ElementRowPatch,
  ElementStatus,
  ElementStore,
  RowUpdateOutcome,
} from "./element-store.ts";

export type ElementEditInput = {
  /** Já validado como uuid por quem chama. */
  id: string;
  name?: string;
  version?: string;
  handle?: string;
  kind?: ElementKind;
  status?: ElementStatus;
  /** `null` limpa a descrição. */
  description?: string | null;
  /** Imagens atuais que ficam, na ordem. Omitido mantém todas; `[]` remove todas. */
  keepImageIds?: readonly string[];
  /** MCP: id fora do elemento ou repetido é erro, sem escrita. A rota web ignora esses ids. */
  strictImageIds?: boolean;
  /** MCP: gerações ou uploads do próprio usuário, lidos com `loadAssetImages`. */
  addAssetIds?: readonly string[];
  /** Rota web: data URLs, validadas depois do limite de imagens. */
  images?: readonly string[];
};

export type ElementEditDeps = {
  store: ElementStore;
  loadAssetImages: (userId: string, assetIds: readonly string[]) => Promise<AssetImagesOutcome>;
  /** Validade dos links assinados das imagens devolvidas. */
  ttlSeconds: number;
};

export type ElementEditError =
  | { code: "not-found" }
  | { code: "image-ids" }
  | { code: "asset"; message: string }
  | { code: "asset-read" }
  | { code: "max-images" }
  | { code: "invalid-image" }
  | { code: "invalid-handle" }
  | { code: "handle-taken" }
  | { code: "failed" };

export type ElementEditOutcome =
  | {
      ok: true;
      element: ElementTag;
      /** Identificador depois da edição. */
      handle: string;
      /** Identificador antes da edição. */
      previousHandle: string;
      /** True só quando o identificador mudou de fato (comparação exata). */
      handleChanged: boolean;
    }
  | { ok: false; error: ElementEditError };

type KeepPlan = { kept: ElementImageRow[]; removed: ElementImageRow[] };

/**
 * Decide quais imagens atuais ficam e em que ordem. Com `strict`, id fora do elemento ou repetido
 * devolve null (nada deve ser escrito). Sem `strict`, esses ids são ignorados, como na rota web.
 */
export function planKeptImages(
  existing: readonly ElementImageRow[],
  keepIds: readonly string[] | undefined,
  strict: boolean,
): KeepPlan | null {
  if (keepIds === undefined) return { kept: [...existing], removed: [] };
  const kept: ElementImageRow[] = [];
  const seen = new Set<string>();
  for (const wanted of keepIds) {
    const match = existing.find((image) => image.id === wanted);
    if (!match || seen.has(wanted)) {
      if (strict) return null;
      continue;
    }
    seen.add(wanted);
    kept.push(match);
  }
  return { kept, removed: existing.filter((image) => !seen.has(image.id)) };
}

function buildPatch(input: ElementEditInput): ElementRowPatch {
  const patch: ElementRowPatch = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.version !== undefined) patch.version = input.version;
  if (input.kind !== undefined) patch.kind = input.kind;
  if (input.status !== undefined) patch.status = input.status;
  if (input.description !== undefined) patch.description = input.description;
  if (input.handle !== undefined) {
    patch.handle = input.handle;
    patch.trigger_tag = `@${input.handle}`;
  }
  patch.updated_at = new Date().toISOString();
  return patch;
}

/**
 * Edita o elemento do dono. Tudo que pode recusar a edição é conferido antes da primeira escrita,
 * que é a linha do elemento; as imagens só mudam depois. Falha depois da linha não desfaz a linha
 * (igual à rota), mas remove os objetos e as linhas novas enviados nesta edição.
 */
export async function editElement(
  deps: ElementEditDeps,
  userId: string,
  input: ElementEditInput,
): Promise<ElementEditOutcome> {
  const { store } = deps;
  const fail = (error: ElementEditError): ElementEditOutcome => ({ ok: false, error });

  let loaded: ElementRow | null;
  try {
    loaded = await store.findOwned(userId, input.id);
  } catch (error) {
    logError("elements: patch lookup failed", error);
    return fail({ code: "failed" });
  }
  if (!loaded) return fail({ code: "not-found" });

  let existing: ElementImageRow[];
  try {
    existing = await store.listImages([input.id]);
  } catch (error) {
    logError("elements: patch images lookup failed", error);
    return fail({ code: "failed" });
  }

  const plan = planKeptImages(existing, input.keepImageIds, input.strictImageIds === true);
  if (!plan) return fail({ code: "image-ids" });

  // O limite conta antes de ler qualquer asset: cada id de asset vira uma imagem.
  const assetIds = input.addAssetIds ?? [];
  const dataUrls = input.images ?? [];
  if (plan.kept.length + assetIds.length + dataUrls.length > MAX_ELEMENT_IMAGES) {
    return fail({ code: "max-images" });
  }

  let fromAssets: ParsedDataUrl[] = [];
  if (assetIds.length > 0) {
    let read: AssetImagesOutcome;
    try {
      read = await deps.loadAssetImages(userId, assetIds);
    } catch (error) {
      logError("mcp update_element: asset read failed", error);
      return fail({ code: "asset-read" });
    }
    if (!read.ok) return fail({ code: "asset", message: read.message });
    fromAssets = read.images;
  }

  const prepared = prepareImages([...dataUrls]);
  if (!prepared) return fail({ code: "invalid-image" });

  if (input.handle !== undefined && !isValidHandle(input.handle)) {
    return fail({ code: "invalid-handle" });
  }

  let outcome: RowUpdateOutcome;
  try {
    outcome = await store.updateRow(userId, input.id, buildPatch(input));
  } catch (error) {
    logError("elements: patch update failed", error);
    return fail({ code: "failed" });
  }
  if (outcome.kind === "handle-taken") return fail({ code: "handle-taken" });
  if (outcome.kind === "missing") return fail({ code: "not-found" });

  return saveImages(
    deps,
    userId,
    input.id,
    { kept: plan.kept, removed: plan.removed, newImages: [...fromAssets, ...prepared] },
    outcome.row,
    loaded.handle,
  );
}

type ImagePlan = KeepPlan & { newImages: ParsedDataUrl[] };

/** Escreve as imagens na ordem da rota: envia, insere, zera capas, reordena, põe capa, apaga, relê. */
async function saveImages(
  deps: ElementEditDeps,
  userId: string,
  id: string,
  plan: ImagePlan,
  row: ElementRow,
  previousHandle: string,
): Promise<ElementEditOutcome> {
  const { store } = deps;
  const { kept, removed, newImages } = plan;
  let uploadedPaths: string[] = [];
  try {
    if (newImages.length > 0) {
      uploadedPaths = await store.uploadImages(userId, id, newImages);
    }

    let inserted: ElementImageRow[] = [];
    if (uploadedPaths.length > 0) {
      inserted = await store.insertImages(
        uploadedPaths.map((path, index) => ({
          element_id: id,
          storage_path: path,
          thumb_path: null,
          is_cover: false,
          sort_order: kept.length + index,
        })),
      );
    }

    // Zera todas as capas antes: o índice parcial único nunca vê duas capas ao mesmo tempo.
    await store.resetCovers(id);
    await Promise.all(kept.map((image, index) => store.setSortOrder(id, image.id, index)));

    const finalOrder = [...kept, ...inserted];
    if (finalOrder.length > 0) await store.setCover(id, finalOrder[0].id);

    if (removed.length > 0) await store.deleteImages(id, removed.map((image) => image.id));
    await store.removeObjects(
      userId,
      removed.map((image) => image.storage_path),
    );

    const finalImages = await store.listImages([id]);
    const urls = await store.signPaths(
      userId,
      finalImages.map((image) => image.storage_path),
      deps.ttlSeconds,
    );
    const element = toElementTag(row, groupImagesByElement(finalImages).get(id) ?? [], urls);
    return {
      ok: true,
      element,
      handle: row.handle,
      previousHandle,
      handleChanged: row.handle !== previousHandle,
    };
  } catch (error) {
    logError("elements: patch save failed", error);
    if (uploadedPaths.length > 0) {
      // Linhas das imagens novas não sobrevivem aos objetos; objetos novos saem do Storage.
      try {
        await store.deleteImageRowsByPaths(id, uploadedPaths);
      } catch (cleanupError) {
        logError("elements: patch row cleanup failed", cleanupError);
      }
      try {
        await store.removeObjects(userId, uploadedPaths);
      } catch (cleanupError) {
        logError("elements: patch object cleanup failed", cleanupError);
      }
    }
    return { ok: false, error: { code: "failed" } };
  }
}
