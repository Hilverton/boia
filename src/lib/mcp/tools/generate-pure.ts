// Lógica pura da ferramenta MCP `generate`: parâmetros por tipo de modelo, papéis das referências,
// montagem do corpo das rotas de geração e leitura das respostas. Sem `server-only` e sem I/O,
// para rodar em `node --test`.

import { STANDARD_SIZES } from "../../../data/models.ts";
import type { AspectRatio, ModelQuality } from "../../../types/index.ts";

/** Mesmas proporções aceitas pelas rotas de geração (chaves de `STANDARD_SIZES`). */
export const ASPECT_RATIOS = Object.keys(STANDARD_SIZES["1K"]) as [AspectRatio, ...AspectRatio[]];
export const IMAGE_QUALITIES = ["1K", "2K", "4K"] as const;
export const DEFAULT_IMAGE_ASPECT_RATIO: AspectRatio = "1:1";
export const DEFAULT_VIDEO_ASPECT_RATIO: AspectRatio = "16:9";
export const DEFAULT_IMAGE_QUALITY: ModelQuality = "1K";
export const DEFAULT_IMAGE_COUNT = 1;
/** Limite de referências por chamada da ferramenta. */
export const MAX_REFS = 8;

export type ModelKind = "image" | "video";
export type RefRole = "reference" | "first" | "last";
export type RefKind = "image" | "video" | "audio";

/** Papel e tipo de uma referência já resolvida (o tipo só existe depois da consulta ao banco). */
export interface RefShape {
  role: RefRole;
  kind: RefKind;
}

export type Check = { ok: true } | { ok: false; message: string };

const OK: Check = { ok: true };

function fail(message: string): Check {
  return { ok: false, message };
}

export interface GenerateParams {
  aspectRatio?: AspectRatio;
  resolution?: string;
  quality?: ModelQuality;
  count?: number;
  duration?: number;
  negativePrompt?: string;
}

export interface GenerateInput {
  model: string;
  prompt: string;
  projectId: string;
  params?: GenerateParams;
  ignoreMissingTags?: boolean;
}

/** Campos de referência do corpo das rotas, já resolvidos a partir dos assets do usuário. */
export interface RefFields {
  attachments: string[];
  frameImages: string[];
  referenceVideoIds: string[];
  referenceVideoPaths: string[];
  referenceAudioPaths: string[];
}

export function emptyRefFields(): RefFields {
  return {
    attachments: [],
    frameImages: [],
    referenceVideoIds: [],
    referenceVideoPaths: [],
    referenceAudioPaths: [],
  };
}

/** Parâmetros que só existem em um tipo de modelo. Recusados no outro, para não fingir suporte. */
export function checkParams(kind: ModelKind, params: GenerateParams = {}): Check {
  if (kind === "image") {
    if (params.duration !== undefined) return fail("params.duration só se aplica a modelos de vídeo.");
    if (params.resolution !== undefined) {
      return fail("params.resolution só se aplica a modelos de vídeo.");
    }
    return OK;
  }
  if (params.quality !== undefined) return fail("params.quality só se aplica a modelos de imagem.");
  if (params.count !== undefined) return fail("params.count só se aplica a modelos de imagem.");
  return OK;
}

/**
 * Papéis das referências contra o tipo do modelo. `first` e `last` são quadros do vídeo: só existem
 * em modelo de vídeo, só aceitam imagem, e `last` exige `first`. Áudio e vídeo entram só como
 * `reference`, e só em modelo de vídeo. Roda depois de resolver os ids, porque o tipo do arquivo
 * (imagem, vídeo, áudio) só existe no banco.
 */
export function checkRefRoles(refs: readonly RefShape[], modelKind: ModelKind): Check {
  let firsts = 0;
  let lasts = 0;
  for (const ref of refs) {
    if (ref.role === "reference") {
      if (ref.kind !== "image" && modelKind !== "video") {
        return fail("Vídeo e áudio de referência só existem em modelo de vídeo.");
      }
      continue;
    }
    if (modelKind !== "video") return fail("Quadros first e last só existem em modelo de vídeo.");
    if (ref.kind !== "image") return fail(`Quadro ${ref.role} precisa ser imagem.`);
    if (ref.role === "first") firsts += 1;
    else lasts += 1;
  }
  if (firsts > 1 || lasts > 1) return fail("Use no máximo um quadro first e um quadro last.");
  if (lasts > 0 && firsts === 0) return fail("Quadro last exige um quadro first.");
  return OK;
}

export type ImageMime = "image/png" | "image/jpeg" | "image/webp";

/** MIME de uma imagem guardada no Storage, pela extensão do path. Null para o que não é imagem aceita. */
export function imageMimeFromPath(path: string): ImageMime | null {
  const dot = path.lastIndexOf(".");
  if (dot < 0) return null;
  const ext = path.slice(dot + 1).toLowerCase();
  if (ext === "png") return "image/png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "webp") return "image/webp";
  return null;
}

/** Corpo de `POST /api/runware/generate` (imagem). Campos opcionais só entram quando definidos. */
export interface ImageBody {
  projectId: string;
  modelId: string;
  prompt: string;
  negativePrompt?: string;
  aspectRatio: AspectRatio;
  quality: ModelQuality;
  count: number;
  ignoreMissing: boolean;
  attachments: string[];
}

/** Corpo de `POST /api/runware/video` (vídeo). Campos opcionais só entram quando definidos. */
export interface VideoBody {
  projectId: string;
  modelId: string;
  prompt: string;
  negativePrompt?: string;
  aspectRatio: AspectRatio;
  duration?: number;
  resolution?: string;
  ignoreMissing: boolean;
  attachments: string[];
  frameImages: string[];
  referenceVideoIds: string[];
  referenceVideoPaths: string[];
  referenceAudioPaths: string[];
}

export function buildImageBody(input: GenerateInput, fields: RefFields): ImageBody {
  const params = input.params ?? {};
  return {
    projectId: input.projectId,
    modelId: input.model,
    prompt: input.prompt,
    ...(params.negativePrompt === undefined ? {} : { negativePrompt: params.negativePrompt }),
    aspectRatio: params.aspectRatio ?? DEFAULT_IMAGE_ASPECT_RATIO,
    quality: params.quality ?? DEFAULT_IMAGE_QUALITY,
    count: params.count ?? DEFAULT_IMAGE_COUNT,
    ignoreMissing: input.ignoreMissingTags ?? false,
    attachments: fields.attachments,
  };
}

export function buildVideoBody(input: GenerateInput, fields: RefFields): VideoBody {
  const params = input.params ?? {};
  return {
    projectId: input.projectId,
    modelId: input.model,
    prompt: input.prompt,
    ...(params.negativePrompt === undefined ? {} : { negativePrompt: params.negativePrompt }),
    aspectRatio: params.aspectRatio ?? DEFAULT_VIDEO_ASPECT_RATIO,
    ...(params.duration === undefined ? {} : { duration: params.duration }),
    ...(params.resolution === undefined ? {} : { resolution: params.resolution }),
    ignoreMissing: input.ignoreMissingTags ?? false,
    attachments: fields.attachments,
    frameImages: fields.frameImages,
    referenceVideoIds: fields.referenceVideoIds,
    referenceVideoPaths: fields.referenceVideoPaths,
    referenceAudioPaths: fields.referenceAudioPaths,
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Texto de erro de uma rota com status >= 400: `error`, com `detail` depois de `: `. */
export function serviceErrorMessage(payload: unknown): string {
  const record = asRecord(payload);
  const error =
    typeof record?.error === "string" && record.error !== "" ? record.error : "Falha na geração.";
  const detail = typeof record?.detail === "string" && record.detail !== "" ? record.detail : null;
  return detail ? `${error}: ${detail}` : error;
}

/** Uma geração como a ferramenta a lê: id e status são o que o `wait` usa. */
export interface GenerationLike {
  id: string;
  status: string;
  [key: string]: unknown;
}

export function isGenerationLike(value: unknown): value is GenerationLike {
  const record = asRecord(value);
  return record !== null && typeof record.id === "string" && typeof record.status === "string";
}

/**
 * Gerações de uma resposta de criação: `generations` (imagem, uma por tarefa) ou `generation`
 * (vídeo). Null quando a resposta não tem a forma esperada; a lista não é filtrada por item.
 */
export function readGenerations(payload: unknown): GenerationLike[] | null {
  const record = asRecord(payload);
  if (!record) return null;
  if (Array.isArray(record.generations)) {
    return record.generations.every(isGenerationLike) ? record.generations : null;
  }
  return isGenerationLike(record.generation) ? [record.generation] : null;
}

/** A geração de uma resposta de `GET /api/generations/[id]` (`{ generation }`), ou null. */
export function readGeneration(payload: unknown): GenerationLike | null {
  const record = asRecord(payload);
  return record && isGenerationLike(record.generation) ? record.generation : null;
}

/** Ainda não terminou: o `wait` continua consultando. */
export function isGenerating(item: GenerationLike): boolean {
  return item.status === "generating";
}
