import "server-only";

import { NextResponse } from "next/server";
import * as z from "zod";

import { STANDARD_SIZES } from "@/data/models";
import { validAttachments } from "@/lib/attachments";
import { getRunwareKey } from "@/lib/dal";
import { toGenerationItem, type GenerationSource } from "@/lib/generations";
import { rateLimit } from "@/lib/rate-limit";
import { QUEUE_WINDOW_MS, queueFullMessage } from "@/lib/queue-limit";
import { getCatalog, getModelSchema, MODEL_ID_PATTERN } from "@/lib/runware/catalog";
import { runwareFetch, RunwareApiError } from "@/lib/runware/client";
import { pickDimensions } from "@/lib/runware/dimensions";
import { buildImageTask } from "@/lib/runware/image-payload";
import { buildReferenceRequest, MAX_PROMPT_HANDLES } from "@/lib/runware/reference-request";
import { classifyPromptHandles } from "@/lib/runware/references";
import {
  removeReferenceObjects,
  uploadReferenceAttachments,
} from "@/lib/runware/reference-storage";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  AspectRatio,
  Constraint,
  GenerationReference,
  ModelQuality,
  ModelRequestSpec,
  ModelSizeOption,
  RunwareModel,
} from "@/types";
import { logError } from "@/lib/safe-log";
import { getLocale, getMessages } from "@/i18n/server";
import { apiRunwareGenerateMessages } from "@/i18n/messages/app-api-runware-generate";

const NO_STORE = { "Cache-Control": "private, no-store" };
const ACK_TIMEOUT_MS = 15_000;
const COLUMNS =
  "id, prompt, model_key, air, aspect_ratio, quality, image_path, image_url, video_path, video_url, cost_usd, seed, dimensions, negative_prompt, is_favorite, type, project_id, status, created_at, params";
// A task can start well after the request, so element image URLs live longer than for a sync call.
const REFERENCE_URL_TTL_S = 3_600;

const aspectRatios = Object.keys(STANDARD_SIZES["1K"]) as [AspectRatio, ...AspectRatio[]];

const generateSchema = z.object({
  projectId: z.uuid(),
  modelId: z.string().regex(MODEL_ID_PATTERN),
  prompt: z.string().trim().min(1).max(50000),
  negativePrompt: z.string().trim().max(2000).optional(),
  aspectRatio: z.enum(aspectRatios),
  quality: z.enum(["1K", "2K", "4K"]),
  count: z.number().int().min(1).max(4),
  ignoreMissing: z.boolean().optional().default(false),
  modelQuality: z.string().trim().min(1).max(32).optional(),
  attachments: z.array(z.string()).max(8).optional().default([]),
});

/** Spec used when the model schema was not needed: no inputs and no quality accepted. */
function emptySpec(): ModelRequestSpec {
  return {
    inputs: {},
    settings: [],
    settingsQuality: null,
    providerSettings: [],
    resolutions: [],
    outputFormats: [],
    deliveryMethods: [],
    defaultDelivery: null,
    promptDescription: null,
  };
}

function jsonError(error: string, status: number, detail?: string) {
  return NextResponse.json(detail ? { error, detail } : { error }, {
    status,
    headers: NO_STORE,
  });
}

async function resolveDimensions(
  modelId: string,
  aspectRatio: AspectRatio,
  quality: ModelQuality,
): Promise<[number, number]> {
  try {
    const sizes: ModelSizeOption[] = (await getModelSchema(modelId)).sizes;
    return pickDimensions(sizes, aspectRatio, quality);
  } catch {
    // A schema failure must not drop the generation: use the standard map.
    return STANDARD_SIZES[quality][aspectRatio];
  }
}

async function discardRows(ids: string[], userId: string): Promise<void> {
  const { error } = await createAdminClient()
    .from("generations")
    .delete()
    .in("id", ids)
    .eq("user_id", userId)
    .eq("status", "generating");
  if (error) logError("runware generate: discard failed", error);
}

/**
 * Cria as gerações de imagem do usuário (uma tarefa assíncrona por imagem). Mesmo comportamento
 * para a rota `POST /api/runware/generate` e para a ferramenta MCP `generate`.
 */
export async function createImageGeneration(userId: string, body: unknown): Promise<Response> {
  const t = await getMessages(apiRunwareGenerateMessages);
  const locale = await getLocale();
  const limited = rateLimit({ key: `generate:${userId}`, limit: 12, windowMs: 60_000 });
  if (!limited.ok) {
    return NextResponse.json(
      { error: t.rateLimited },
      {
        status: 429,
        headers: { ...NO_STORE, "Retry-After": String(limited.retryAfterS) },
      },
    );
  }

  const parsed = generateSchema.safeParse(body);
  if (!parsed.success) return jsonError(t.invalidGenerationData, 400);

  const {
    projectId,
    modelId,
    prompt,
    negativePrompt,
    aspectRatio,
    quality,
    count,
    ignoreMissing,
    modelQuality,
    attachments,
  } = parsed.data;
  if (!validAttachments(attachments)) return jsonError(t.invalidAttachments, 400);

  const { data: project, error: projectError } = await createAdminClient()
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .eq("owner_id", userId)
    .eq("hidden", false)
    .maybeSingle();
  if (projectError) {
    logError("runware generate: project lookup failed", projectError);
    return jsonError(t.generationFailed, 500);
  }
  if (!project) return jsonError(t.projectNotFound, 404);

  let model: RunwareModel | undefined;
  try {
    const catalog = await getCatalog();
    model = catalog.find((m) => m.id === modelId);
  } catch (error) {
    logError(
      "runware generate: catalog unavailable",
      error,
    );
    return jsonError(t.generationFailed, 502);
  }
  if (!model || !model.air || model.outputKind !== "image" || model.status !== "live") {
    return jsonError(t.modelNotFound, 404);
  }

  // Fila: as imagens em geração do usuário, mais as pedidas agora, não passam do teto. Feito antes
  // de qualquer anexo, linha ou chamada à Runware. Sem lock no banco: duas requisições simultâneas
  // podem passar um pouco do teto. Aceito.
  const { count: running, error: queueError } = await createAdminClient()
    .from("generations")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("type", "image")
    .eq("status", "generating")
    .gt("created_at", new Date(Date.now() - QUEUE_WINDOW_MS).toISOString());
  if (queueError || running === null) {
    logError("runware generate: queue lookup failed", queueError ?? "no count");
    return jsonError(t.generationFailed, 500);
  }
  const queueFull = queueFullMessage("image", running, count);
  if (queueFull) return jsonError(queueFull, 429);

  const credential = await getRunwareKey(userId);
  if (!credential) return jsonError(t.noKeyConfigured, 404);

  // `@image1`-style tags name the attachments of this request; the other handles are elements.
  let promptHandles;
  try {
    promptHandles = await classifyPromptHandles({
      userId,
      prompt,
      counts: { image: attachments.length, video: 0, audio: 0 },
    });
  } catch (error) {
    logError("runware generate: handle lookup failed", error);
    return jsonError(t.generationFailed, 500);
  }
  const handles = promptHandles.elements;
  if (handles.length > MAX_PROMPT_HANDLES) {
    return jsonError(t.tooManyPromptElements, 422);
  }
  let spec: ModelRequestSpec | null = null;
  let constraints: Constraint[] = [];
  let acceptsNegativePrompt = false;
  let positivePrompt = prompt;
  let referenceUrls: string[] = [];
  let referenceList: GenerationReference[] = [];

  if (
    handles.length > 0 ||
    modelQuality !== undefined ||
    attachments.length > 0 ||
    negativePrompt !== undefined
  ) {
    try {
      const fullSchema = await getModelSchema(modelId);
      spec = fullSchema.request;
      constraints = fullSchema.constraints;
      acceptsNegativePrompt = fullSchema.properties.includes("negativePrompt");
    } catch (error) {
      logError(
        "runware generate: schema unavailable",
        error,
      );
      if (
        modelQuality !== undefined ||
        attachments.length > 0 ||
        (handles.length > 0 && !ignoreMissing)
      ) {
        return jsonError(t.generationFailed, 502);
      }
    }
  }

  // The attachments are uploaded before the reference plan is built: the
  // generation row keeps the Storage paths so the panel can show the previews.
  let attachmentPaths: string[] = [];
  if (attachments.length > 0) {
    try {
      attachmentPaths = await uploadReferenceAttachments(userId, attachments);
    } catch (error) {
      logError(
        "runware generate: reference upload failed",
        error,
      );
      return jsonError(t.attachmentsSaveFailed, 500);
    }
  }

  if (spec && (handles.length > 0 || attachments.length > 0)) {
    const references = await buildReferenceRequest({
      userId,
      prompt,
      attachments,
      attachmentPaths,
      spec,
      constraints,
      ignoreMissing,
      urlTtlSeconds: REFERENCE_URL_TTL_S,
      locale,
      promptHandles,
    });
    if (!references.ok) {
      await removeReferenceObjects(attachmentPaths);
      return jsonError(references.error, references.status, references.detail);
    }
    positivePrompt = references.positivePrompt;
    referenceUrls = references.referenceUrls;
    referenceList = references.references;
  }

  // A schema that does not declare negativePrompt ignores the value silently.
  const negativeForTask =
    acceptsNegativePrompt && negativePrompt ? negativePrompt : undefined;

  const [width, height] = await resolveDimensions(modelId, aspectRatio, quality);
  const effectiveSpec = spec ?? emptySpec();

  // One async task per image: each has its own row and taskUUID, so the polling in
  // /api/generations/[id] follows them independently, like a video.
  const tasks: Array<{ taskUUID: string; task: Record<string, unknown> }> = [];
  for (let index = 0; index < count; index += 1) {
    const taskUUID = crypto.randomUUID();
    const built = buildImageTask({
      air: model.air,
      taskUUID,
      positivePrompt,
      width,
      height,
      count: 1,
      spec: effectiveSpec,
      referenceUrls,
      ...(modelQuality === undefined ? {} : { modelQuality }),
      ...(negativeForTask === undefined ? {} : { negativePrompt: negativeForTask }),
    });
    if (!built.ok) {
      if (built.reason === "invalid-quality") {
        return jsonError(t.invalidQuality, 400);
      }
      return jsonError(t.referenceCountNotAccepted, 422);
    }
    tasks.push({ taskUUID, task: { ...built.task, deliveryMethod: "async" } });
  }

  // The rows exist before the tasks are dispatched: a task that Runware accepted (and bills) is
  // never left without a taskUUID to poll, even if the acknowledgement times out or the page closes.
  const admin = createAdminClient();
  const { data: inserted, error: insertError } = await admin
    .from("generations")
    .insert(
      tasks.map(({ taskUUID }) => ({
        user_id: userId,
        project_id: projectId,
        type: "image" as const,
        prompt,
        negative_prompt: negativeForTask ?? null,
        model_key: modelId,
        air: model.air,
        aspect_ratio: aspectRatio,
        quality,
        params: {
          width,
          height,
          count,
          ...(modelQuality === undefined ? {} : { modelQuality }),
          ...(referenceList.length > 0 ? { references: referenceList } : {}),
        },
        status: "generating" as const,
        task_uuid: taskUUID,
        dimensions: `${width}x${height}`,
      })),
    )
    .select(COLUMNS);

  if (insertError || !inserted || inserted.length !== tasks.length) {
    logError(
      "runware generate: persist failed",
      insertError ?? "unexpected row count",
    );
    if (inserted && inserted.length > 0) {
      await discardRows(inserted.map((row) => row.id as string), userId);
    }
    await removeReferenceObjects(attachmentPaths);
    return jsonError(t.registerFailed, 500);
  }

  try {
    // With deliveryMethod "async" the call only acknowledges the tasks.
    await runwareFetch(
      credential.key,
      tasks.map(({ task }) => task),
      ACK_TIMEOUT_MS,
    );
  } catch (error) {
    const ambiguous =
      error instanceof RunwareApiError &&
      (error.status === 504 || (error.status >= 500 && error.detail === undefined));
    if (ambiguous) {
      // Timeout or a bare 5xx/network failure: the tasks may have been accepted and billed, so
      // the rows stay and the polling decides (they expire on their own if Runware never knew them).
      logError("runware generate: acknowledgement unresolved", error);
    } else {
      // Definitive refusal: nothing was dispatched, so the placeholder rows go away.
      await discardRows(inserted.map((row) => row.id as string), userId);
      if (error instanceof RunwareApiError) {
        if (error.status === 401) return jsonError(t.invalidKey, 422);
        logError("runware generate: dispatch failed", error);
        return jsonError(t.generationFailed, 502, error.detail);
      }
      logError("runware generate: dispatch failed", error);
      return jsonError(t.generationFailed, 502);
    }
  }

  const { error: touchError } = await admin
    .from("projects")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", projectId)
    .eq("owner_id", userId);
  if (touchError) logError("runware generate: project touch failed", touchError);

  const generations = inserted.map((row) =>
    toGenerationItem(row as GenerationSource, new Map<string, string>(), undefined, locale),
  );
  // Paid for but not yet resolved: the rows survive a page reload and the poller picks them up.
  return NextResponse.json({ generations }, { status: 202, headers: NO_STORE });
}
