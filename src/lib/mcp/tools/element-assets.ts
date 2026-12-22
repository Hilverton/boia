// `assetIds` de `create_element`: cada id é uma geração ou um upload de imagem do próprio usuário.
// Os bytes são lidos do Storage e o elemento guarda uma cópia. Nada é escrito aqui.
// Imports que tocam `@/` ou server-only são dinâmicos, como em `generate-refs.ts`.

import { ownPaths, validateImageBytes, type ParsedDataUrl } from "../../media-upload.ts";
import { UPLOADS_BUCKET } from "../../uploads.ts";

export type AssetImagesOutcome =
  | { ok: true; images: ParsedDataUrl[] }
  | { ok: false; message: string };

export const ASSET_NOT_FOUND = "Referência não encontrada.";
export const ASSET_NOT_IMAGE = "Elementos aceitam apenas imagens.";
export const ASSET_TOO_LARGE = "A imagem passa do limite de 5 MB para elementos.";
export const ASSET_UNAVAILABLE = "Referência sem imagem disponível.";

/** Bytes lidos do Storage viram imagem de elemento, com o mesmo teto de 5 MB das data URLs. */
export function checkAssetImage(
  bytes: Uint8Array,
): { ok: true; image: ParsedDataUrl } | { ok: false; message: string } {
  const checked = validateImageBytes(bytes);
  if (checked.ok) return { ok: true, image: checked.image };
  return { ok: false, message: checked.reason === "too-large" ? ASSET_TOO_LARGE : ASSET_NOT_IMAGE };
}

/** Lê as imagens dos assets, na ordem pedida. Para no primeiro que falhar. Erro de IO é lançado. */
export async function loadAssetImages(
  userId: string,
  assetIds: readonly string[],
): Promise<AssetImagesOutcome> {
  if (assetIds.length === 0) return { ok: true, images: [] };
  const { createAdminClient } = await import("../../supabase/admin.ts");
  const { GENERATIONS_BUCKET } = await import("../../generations.ts");
  const client = createAdminClient();

  const images: ParsedDataUrl[] = [];
  for (const assetId of assetIds) {
    const { data: generation, error: generationError } = await client
      .from("generations")
      .select("type, image_path")
      .eq("id", assetId)
      .eq("user_id", userId)
      .eq("hidden", false)
      .eq("status", "ready")
      .maybeSingle();
    if (generationError) throw generationError;

    let bucket = GENERATIONS_BUCKET;
    let path: string | null;
    if (generation) {
      if (generation.type !== "image") return { ok: false, message: ASSET_NOT_IMAGE };
      path = generation.image_path;
    } else {
      const { data: upload, error: uploadError } = await client
        .from("uploads")
        .select("kind, storage_path")
        .eq("id", assetId)
        .eq("owner_id", userId)
        .maybeSingle();
      if (uploadError) throw uploadError;
      if (!upload) return { ok: false, message: ASSET_NOT_FOUND };
      if (upload.kind !== "image") return { ok: false, message: ASSET_NOT_IMAGE };
      bucket = UPLOADS_BUCKET;
      path = upload.storage_path;
    }

    if (!path) return { ok: false, message: ASSET_UNAVAILABLE };
    // Só o que está na pasta do próprio usuário é lido.
    if (ownPaths(userId, [path]).length === 0) return { ok: false, message: ASSET_NOT_FOUND };

    const { data, error } = await client.storage.from(bucket).download(path);
    if (error || !data) throw new Error("element asset download failed");
    const checked = checkAssetImage(new Uint8Array(await data.arrayBuffer()));
    if (!checked.ok) return { ok: false, message: checked.message };
    images.push(checked.image);
  }
  return { ok: true, images };
}
