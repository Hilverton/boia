// Referências da ferramenta `generate`: cada assetId é uma geração ou um upload do próprio usuário.
// Confere o papel contra o tipo do modelo, lê os bytes do Storage e monta os campos do corpo das
// rotas. Vídeo e áudio de upload são reenviados para a pasta `references` (as rotas exigem isso), e
// esses objetos saem do Storage em qualquer falha antes da geração e em qualquer recusa do serviço.
// Imports que tocam `@/` ou server-only são dinâmicos, como em `catalog.ts` e `assets.ts`.

import { ownPaths } from "../../media-upload.ts";
import { uploadAudioReferences, validateAudioBytes } from "../../runware/audio-references.ts";
import { uploadVideoReferences, validateVideoBytes } from "../../runware/video-reference-uploads.ts";
import { logError } from "../../safe-log.ts";
import { UPLOADS_BUCKET } from "../../uploads.ts";

import {
  checkRefRoles,
  emptyRefFields,
  imageMimeFromPath,
  type ModelKind,
  type RefFields,
  type RefKind,
  type RefRole,
  type RefShape,
} from "./generate-pure.ts";

export interface RefInput {
  assetId: string;
  role: RefRole;
}

export type RefsOutcome =
  | { ok: true; fields: RefFields; uploaded: string[] }
  | { ok: false; message: string };

const NOT_FOUND = "Referência não encontrada.";
const READ_FAILED = "Não foi possível ler as referências.";

/** Erro com texto para a ferramenta: a mensagem vai ao cliente como está. */
class RefFailure extends Error {}

/**
 * Um asset resolvido. `path` é o objeto do Storage de onde os bytes saem (imagem e áudio/vídeo de
 * upload). Null quando não há bytes a ler aqui: vídeo de geração, que o serviço resolve pelo id.
 */
interface Asset {
  id: string;
  origin: "generation" | "upload";
  kind: RefKind;
  path: string | null;
}

function failure(message: string): RefsOutcome {
  return { ok: false, message };
}

async function admin() {
  const { createAdminClient } = await import("../../supabase/admin.ts");
  return createAdminClient();
}

/** Procura o asset em gerações prontas e visíveis do usuário, depois em uploads dele. */
async function findAsset(userId: string, assetId: string): Promise<Asset | null> {
  const client = await admin();
  const { data: generation, error: generationError } = await client
    .from("generations")
    .select("id, type, image_path")
    .eq("id", assetId)
    .eq("user_id", userId)
    .eq("hidden", false)
    .eq("status", "ready")
    .maybeSingle();
  if (generationError) throw generationError;
  if (generation) {
    if (generation.type === "video") {
      return { id: generation.id, origin: "generation", kind: "video", path: null };
    }
    return { id: generation.id, origin: "generation", kind: "image", path: generation.image_path };
  }

  const { data: upload, error: uploadError } = await client
    .from("uploads")
    .select("id, kind, storage_path")
    .eq("id", assetId)
    .eq("owner_id", userId)
    .maybeSingle();
  if (uploadError) throw uploadError;
  if (!upload) return null;
  return { id: upload.id, origin: "upload", kind: upload.kind, path: upload.storage_path };
}

async function downloadBytes(bucket: string, path: string): Promise<Uint8Array> {
  const { data, error } = await (await admin()).storage.from(bucket).download(path);
  if (error || !data) throw new Error("reference download failed");
  return new Uint8Array(await data.arrayBuffer());
}

/** Imagem do Storage como data URL, no formato que o validador de anexos aceita. */
async function imageDataUrl(asset: Asset, path: string): Promise<string> {
  const mime = imageMimeFromPath(path);
  if (!mime) throw new RefFailure("Formato de imagem não suportado.");
  const bucket =
    asset.origin === "generation"
      ? (await import("../../generations.ts")).GENERATIONS_BUCKET
      : UPLOADS_BUCKET;
  const bytes = await downloadBytes(bucket, path);
  return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

/** Vídeo de upload: confere os bytes e reenvia para `<userId>/references/`. */
async function reuploadVideo(userId: string, path: string): Promise<string> {
  const checked = validateVideoBytes(await downloadBytes(UPLOADS_BUCKET, path));
  if (!checked.ok) throw new RefFailure("Vídeo de referência inválido.");
  const [stored] = await uploadVideoReferences(userId, [checked.video]);
  return stored;
}

/** Áudio de upload: confere os bytes e reenvia para `<userId>/references/`. */
async function reuploadAudio(userId: string, path: string): Promise<string> {
  const checked = validateAudioBytes(await downloadBytes(UPLOADS_BUCKET, path));
  if (!checked.ok) throw new RefFailure("Áudio de referência inválido.");
  const [stored] = await uploadAudioReferences(userId, [checked.audio]);
  return stored;
}

/**
 * Remove objetos reenviados por esta ferramenta. Vídeo e áudio ficam no bucket `generations`
 * (`VIDEO_BUCKET` e `AUDIO_BUCKET`), o mesmo que `removeReferenceObjects` limpa.
 */
export async function removeUploadedRefs(paths: readonly string[]): Promise<void> {
  if (paths.length === 0) return;
  const { removeReferenceObjects } = await import("../../runware/reference-storage.ts");
  await removeReferenceObjects([...paths]);
}

/**
 * Resolve as referências do pedido em campos do corpo das rotas. Primeiro confere tudo que não
 * escreve nada (existência, dono, papel contra o tipo do modelo); só depois lê e reenvia os
 * arquivos. `uploaded` lista os objetos reenviados: quem chama os remove se a geração não for aceita.
 */
export async function resolveRefs(
  userId: string,
  refs: readonly RefInput[],
  modelKind: ModelKind,
): Promise<RefsOutcome> {
  if (refs.length === 0) return { ok: true, fields: emptyRefFields(), uploaded: [] };

  const uploaded: string[] = [];
  try {
    const assets: Asset[] = [];
    for (const ref of refs) {
      const asset = await findAsset(userId, ref.assetId);
      if (!asset) return failure(NOT_FOUND);
      assets.push(asset);
    }

    const shapes: RefShape[] = refs.map((ref, index) => ({
      role: ref.role,
      kind: assets[index].kind,
    }));
    const roles = checkRefRoles(shapes, modelKind);
    if (!roles.ok) return failure(roles.message);

    for (const asset of assets) {
      if (asset.kind === "image" && asset.path === null) {
        return failure("Referência sem imagem disponível.");
      }
      // Só o que está na pasta do próprio usuário é lido ou reenviado.
      if (asset.path !== null && ownPaths(userId, [asset.path]).length === 0) {
        return failure(NOT_FOUND);
      }
      if (asset.kind === "image" && asset.path !== null && !imageMimeFromPath(asset.path)) {
        return failure("Formato de imagem não suportado.");
      }
    }

    const fields = emptyRefFields();
    const frames: Partial<Record<"first" | "last", string>> = {};
    for (const [index, ref] of refs.entries()) {
      const asset = assets[index];
      if (asset.kind === "video" && asset.origin === "generation") {
        fields.referenceVideoIds.push(asset.id);
        continue;
      }
      if (asset.kind === "image" && asset.path !== null) {
        const dataUrl = await imageDataUrl(asset, asset.path);
        if (ref.role === "reference") fields.attachments.push(dataUrl);
        else frames[ref.role] = dataUrl;
        continue;
      }
      if (asset.path === null) throw new RefFailure(READ_FAILED);
      if (asset.kind === "video") {
        const path = await reuploadVideo(userId, asset.path);
        uploaded.push(path);
        fields.referenceVideoPaths.push(path);
        continue;
      }
      if (asset.kind === "audio") {
        const path = await reuploadAudio(userId, asset.path);
        uploaded.push(path);
        fields.referenceAudioPaths.push(path);
      }
    }
    // Quadros na ordem do vídeo: first, depois last (`last` sem `first` já foi recusado).
    fields.frameImages = [frames.first, frames.last].filter(
      (dataUrl): dataUrl is string => dataUrl !== undefined,
    );
    return { ok: true, fields, uploaded };
  } catch (error) {
    await removeUploadedRefs(uploaded);
    if (error instanceof RefFailure) return failure(error.message);
    logError("mcp generate: refs failed", error);
    return failure(READ_FAILED);
  }
}
