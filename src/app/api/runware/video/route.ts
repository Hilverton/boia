import { NextResponse } from "next/server";
import * as z from "zod";

import { STANDARD_SIZES } from "@/data/models";
import { validAttachments } from "@/lib/attachments";
import { getRunwareKey, requireUser } from "@/lib/dal";
import { toGenerationItem, type GenerationSource } from "@/lib/generations";
import { rateLimit } from "@/lib/rate-limit";
import { getCatalog, getModelSchema, MODEL_ID_PATTERN } from "@/lib/runware/catalog";
import { runwareFetch, RunwareApiError } from "@/lib/runware/client";
import { pickDimensions } from "@/lib/runware/dimensions";
import { pickVideoSize } from "@/lib/runware/video-size";
import { describeVideoAttachments, extractHandles } from "@/lib/runware/prompt-refs";
import { buildReferenceRequest, MAX_PROMPT_HANDLES } from "@/lib/runware/reference-request";
import {
  removeReferenceObjects,
  uploadReferenceAttachments,
} from "@/lib/runware/reference-storage";
import { resolveVideoReferences, type ResolvedVideoReference } from "@/lib/runware/video-references";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AspectRatio, GenerationReference, RunwareModel } from "@/types";

export const maxDuration = 120;

const NO_STORE = { "Cache-Control": "private, no-store" };
const ACK_TIMEOUT_MS = 15_000;
const COLUMNS =
  "id, prompt, model_key, air, aspect_ratio, quality, image_path, image_url, video_path, video_url, cost_usd, seed, dimensions, negative_prompt, is_favorite, type, project_id, status, created_at, params";

const aspectRatios = Object.keys(STANDARD_SIZES["1K"]) as [AspectRatio, ...AspectRatio[]];

const videoSchema = z.object({
  modelId: z.string().regex(MODEL_ID_PATTERN),
  prompt: z.string().trim().min(1).max(4000),
  negativePrompt: z.string().trim().max(2000).optional(),
  projectId: z.uuid(),
  aspectRatio: z.enum(aspectRatios),
  duration: z.number().int().min(1).max(600).optional(),
  resolution: z.string().optional(),
  ignoreMissing: z.boolean().optional().default(false),
  attachments: z.array(z.string()).max(8).optional().default([]),
  // Ids of the caller's own videos, picked in the gallery as references.
  referenceVideoIds: z.array(z.uuid()).max(8).optional().default([]),
});

// A video task can start well after the request, so element image URLs live longer than for images.
const REFERENCE_URL_TTL_S = 3_600;

function jsonError(error: string, status: number, detail?: string) {
  return NextResponse.json(detail ? { error, detail } : { error }, {
    status,
    headers: NO_STORE,
  });
}

function log(message: string, error: unknown): void {
  console.error(message, error instanceof Error ? error.message : "unknown");
}

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

  const limited = rateLimit({ key: `video:${user.userId}`, limit: 12, windowMs: 60_000 });
  if (!limited.ok) {
    return NextResponse.json(
      { error: "Muitas gerações em pouco tempo. Tente novamente em instantes." },
      {
        status: 429,
        headers: { ...NO_STORE, "Retry-After": String(limited.retryAfterS) },
      },
    );
  }

  // Requiring JSON forces a CORS preflight for cross-site callers.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError("Dados de geração inválidos.", 415);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Dados de geração inválidos.", 400);
  }
  const parsed = videoSchema.safeParse(body);
  if (!parsed.success) return jsonError("Dados de geração inválidos.", 400);

  const { projectId, modelId, prompt, negativePrompt, aspectRatio, ignoreMissing, attachments } =
    parsed.data;
  const referenceVideoIds = parsed.data.referenceVideoIds;
  if (!validAttachments(attachments)) return jsonError("Imagens anexadas inválidas.", 400);
  if (extractHandles(prompt).length > MAX_PROMPT_HANDLES) {
    return jsonError("Muitos elementos citados no prompt.", 422);
  }

  const { data: project, error: projectError } = await createAdminClient()
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .eq("owner_id", user.userId)
    .eq("hidden", false)
    .maybeSingle();
  if (projectError) {
    log("runware video: project lookup failed", projectError);
    return jsonError("Falha na geração.", 500);
  }
  if (!project) return jsonError("Projeto não encontrado.", 404);

  let model: RunwareModel | undefined;
  try {
    model = (await getCatalog()).find((m) => m.id === modelId);
  } catch (error) {
    log("runware video: catalog unavailable", error);
    return jsonError("Falha na geração.", 502);
  }
  if (!model || !model.air || model.outputKind !== "video" || model.status !== "live") {
    return jsonError("Modelo não encontrado.", 404);
  }

  let schema;
  try {
    schema = await getModelSchema(modelId);
  } catch (error) {
    log("runware video: schema unavailable", error);
    return jsonError("Falha na geração.", 502);
  }

  // A schema that does not declare negativePrompt ignores the value silently.
  const negativeForTask =
    schema.properties.includes("negativePrompt") && negativePrompt ? negativePrompt : undefined;

  const video = schema.video;
  if (!video) return jsonError("Modelo sem suporte a vídeo.", 400);

  // Duration comes from the schema; a model that declares none gets the model default.
  const durationSpec = video.duration;
  let duration: number | undefined;
  if (durationSpec) {
    duration = parsed.data.duration ?? durationSpec.default;
    if (duration < durationSpec.min || duration > durationSpec.max) {
      return jsonError("Duração inválida para este modelo.", 400);
    }
  }

  // A schema that declares `resolution` uses it exclusively; otherwise the
  // chosen aspect ratio is resolved into width/height from the published sizes.
  const resolutions = video.resolutions;
  let resolution: string | undefined;
  let width: number | undefined;
  let height: number | undefined;
  let useSize = false;
  if (resolutions.length > 0) {
    resolution = parsed.data.resolution ?? resolutions[0];
    if (!resolutions.includes(resolution)) {
      return jsonError("Resolução inválida para este modelo.", 400);
    }
    // A bare `resolution` ignores the chosen aspect ratio (it follows the input media, else the
    // model default). When the model also publishes sizes for that resolution, send those instead.
    const sized = pickVideoSize(schema.sizes, resolution, aspectRatio);
    if (sized) {
      [width, height] = sized;
      useSize = true;
    }
  } else {
    [width, height] = pickDimensions(schema.sizes, aspectRatio, "1K");
  }

  const credential = await getRunwareKey(user.userId);
  if (!credential) return jsonError("Nenhuma chave Runware configurada.", 404);

  let positivePrompt = prompt;
  let referenceUrls: string[] = [];
  let referenceList: GenerationReference[] = [];

  // The attachments are uploaded before the reference plan is built: the
  // generation row keeps the Storage paths so the panel can show the previews.
  let attachmentPaths: string[] = [];
  if (attachments.length > 0) {
    try {
      attachmentPaths = await uploadReferenceAttachments(user.userId, attachments);
    } catch (error) {
      console.error(
        "runware video: reference upload failed",
        error instanceof Error ? error.message : "unknown",
      );
      return jsonError("Não foi possível salvar as imagens anexadas.", 500);
    }
  }

  if (extractHandles(prompt).length > 0 || attachments.length > 0) {
    const references = await buildReferenceRequest({
      userId: user.userId,
      prompt,
      attachments,
      attachmentPaths,
      spec: schema.request,
      constraints: schema.constraints,
      ignoreMissing,
      urlTtlSeconds: REFERENCE_URL_TTL_S,
    });
    if (!references.ok) {
      await removeReferenceObjects(attachmentPaths);
      return jsonError(references.error, references.status, references.detail);
    }
    positivePrompt = references.positivePrompt;
    referenceUrls = references.referenceUrls;
    referenceList = references.references;
    const limits = schema.request.inputs.referenceImages;
    if (referenceUrls.length > 0 && limits) {
      if (limits.minItems !== undefined && referenceUrls.length < limits.minItems) {
        return jsonError(`Este modelo precisa de pelo menos ${limits.minItems} imagens de referência.`, 422);
      }
      if (limits.maxItems !== undefined && referenceUrls.length > limits.maxItems) {
        return jsonError("Muitas imagens de referência para este modelo.", 422);
      }
    }
  }

  // Videos picked as references are the caller's own generations: the URL comes
  // from Storage (signed) or the stored remote URL, never from the request body.
  let referenceVideos: ResolvedVideoReference[] = [];
  if (referenceVideoIds.length > 0) {
    const limits = schema.request.inputs.referenceVideos;
    if (!limits) return jsonError("Este modelo não aceita vídeos de referência.", 422);
    const resolved = await resolveVideoReferences(user.userId, referenceVideoIds);
    if (!resolved.ok) return jsonError(resolved.error, resolved.status);
    if (limits.maxItems !== undefined && resolved.videos.length > limits.maxItems) {
      return jsonError("Muitos vídeos de referência para este modelo.", 422);
    }
    referenceVideos = resolved.videos;
    positivePrompt += describeVideoAttachments(referenceVideos.length);
  }

  const taskUUID = crypto.randomUUID();
  const task = {
    taskType: "videoInference",
    taskUUID,
    model: model.air,
    positivePrompt,
    ...(negativeForTask !== undefined ? { negativePrompt: negativeForTask } : {}),
    ...(referenceUrls.length > 0 || referenceVideos.length > 0
      ? {
          inputs: {
            ...(referenceUrls.length > 0 ? { referenceImages: referenceUrls } : {}),
            ...(referenceVideos.length > 0
              ? { referenceVideos: referenceVideos.map((video) => video.url) }
              : {}),
          },
        }
      : {}),
    ...(duration !== undefined ? { duration } : {}),
    ...(resolution && !useSize ? { resolution } : { width, height }),
    numberResults: 1,
    outputType: "URL",
    includeCost: true,
    deliveryMethod: "async",
  };

  const params = {
    ...(duration !== undefined ? { duration } : {}),
    ...(resolution ? { resolution } : {}),
    ...(width !== undefined ? { width, height } : {}),
    ...(referenceList.length > 0 ? { references: referenceList } : {}),
    // Video references are the user's own rows; the ids are enough to trace them back.
    ...(referenceVideos.length > 0
      ? { referenceVideoIds: referenceVideos.map((video) => video.id) }
      : {}),
  };

  // The row exists before the task is dispatched: a task that Runware accepted (and bills) is
  // never left without a taskUUID to poll, even if the acknowledgement times out.
  const { data: inserted, error: insertError } = await createAdminClient()
    .from("generations")
    .insert({
      user_id: user.userId,
      project_id: projectId,
      type: "video",
      prompt,
      negative_prompt: negativeForTask ?? null,
      model_key: modelId,
      air: model.air,
      aspect_ratio: aspectRatio,
      quality: resolution ?? null,
      params,
      status: "generating",
      task_uuid: taskUUID,
      dimensions: width !== undefined ? `${width}x${height}` : null,
    })
    .select(COLUMNS)
    .single();

  if (insertError || !inserted) {
    log("runware video: persist failed", insertError ?? new Error("no row returned"));
    await removeReferenceObjects(attachmentPaths);
    return jsonError("Não foi possível registrar o vídeo.", 500);
  }

  async function discardRow(): Promise<void> {
    const { error } = await createAdminClient()
      .from("generations")
      .delete()
      .eq("id", inserted!.id)
      .eq("user_id", user!.userId)
      .eq("status", "generating");
    if (error) log("runware video: discard failed", error);
  }

  try {
    // With deliveryMethod "async" the first call only acknowledges the task.
    await runwareFetch(credential.key, [task], ACK_TIMEOUT_MS);
  } catch (error) {
    const ambiguous =
      error instanceof RunwareApiError &&
      (error.status === 504 || (error.status >= 500 && error.detail === undefined));
    if (ambiguous) {
      // Timeout or a bare 5xx/network failure: the task may have been accepted and billed, so
      // the row stays and the polling decides (it expires on its own if Runware never knew it).
      log("runware video: acknowledgement unresolved", error);
    } else {
      // Definitive refusal: nothing was dispatched, so the placeholder row goes away.
      await discardRow();
      if (error instanceof RunwareApiError) {
        if (error.status === 401) return jsonError("Chave Runware inválida.", 422);
        log("runware video: dispatch failed", error);
        return jsonError("Falha na geração.", 502, error.detail);
      }
      log("runware video: dispatch failed", error);
      return jsonError("Falha na geração.", 502);
    }
  }

  const { error: touchError } = await createAdminClient()
    .from("projects")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", projectId)
    .eq("owner_id", user.userId);
  if (touchError) log("runware video: project touch failed", touchError);

  const generation = toGenerationItem(inserted as GenerationSource, new Map<string, string>());
  // A generation paid for but not yet resolved must survive a page reload.
  return NextResponse.json({ generation }, { status: 202, headers: NO_STORE });
}
