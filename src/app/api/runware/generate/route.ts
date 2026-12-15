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
import { buildImageTask } from "@/lib/runware/image-payload";
import { extractHandles } from "@/lib/runware/prompt-refs";
import { buildReferenceRequest, MAX_PROMPT_HANDLES } from "@/lib/runware/reference-request";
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

export const maxDuration = 120;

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
  prompt: z.string().trim().min(1).max(4000),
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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "unknown";
}

async function discardRows(ids: string[], userId: string): Promise<void> {
  const { error } = await createAdminClient()
    .from("generations")
    .delete()
    .in("id", ids)
    .eq("user_id", userId)
    .eq("status", "generating");
  if (error) console.error("runware generate: discard failed", error.message);
}

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

  const limited = rateLimit({ key: `generate:${user.userId}`, limit: 12, windowMs: 60_000 });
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
  const parsed = generateSchema.safeParse(body);
  if (!parsed.success) return jsonError("Dados de geração inválidos.", 400);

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
  if (!validAttachments(attachments)) return jsonError("Imagens anexadas inválidas.", 400);

  const { data: project, error: projectError } = await createAdminClient()
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .eq("owner_id", user.userId)
    .eq("hidden", false)
    .maybeSingle();
  if (projectError) {
    console.error("runware generate: project lookup failed", projectError.message);
    return jsonError("Falha na geração.", 500);
  }
  if (!project) return jsonError("Projeto não encontrado.", 404);

  let model: RunwareModel | undefined;
  try {
    const catalog = await getCatalog();
    model = catalog.find((m) => m.id === modelId);
  } catch (error) {
    console.error(
      "runware generate: catalog unavailable",
      error instanceof Error ? error.message : "unknown",
    );
    return jsonError("Falha na geração.", 502);
  }
  if (!model || !model.air || model.outputKind !== "image" || model.status !== "live") {
    return jsonError("Modelo não encontrado.", 404);
  }

  const credential = await getRunwareKey(user.userId);
  if (!credential) return jsonError("Nenhuma chave Runware configurada.", 404);

  const handles = extractHandles(prompt);
  if (handles.length > MAX_PROMPT_HANDLES) {
    return jsonError("Muitos elementos citados no prompt.", 422);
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
      console.error(
        "runware generate: schema unavailable",
        error instanceof Error ? error.message : "unknown",
      );
      if (
        modelQuality !== undefined ||
        attachments.length > 0 ||
        (handles.length > 0 && !ignoreMissing)
      ) {
        return jsonError("Falha na geração.", 502);
      }
    }
  }

  // The attachments are uploaded before the reference plan is built: the
  // generation row keeps the Storage paths so the panel can show the previews.
  let attachmentPaths: string[] = [];
  if (attachments.length > 0) {
    try {
      attachmentPaths = await uploadReferenceAttachments(user.userId, attachments);
    } catch (error) {
      console.error(
        "runware generate: reference upload failed",
        error instanceof Error ? error.message : "unknown",
      );
      return jsonError("Não foi possível salvar as imagens anexadas.", 500);
    }
  }

  if (spec && (handles.length > 0 || attachments.length > 0)) {
    const references = await buildReferenceRequest({
      userId: user.userId,
      prompt,
      attachments,
      attachmentPaths,
      spec,
      constraints,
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
        return jsonError("Qualidade inválida para este modelo.", 400);
      }
      return jsonError("Este modelo não aceita essa quantidade de imagens de referência.", 422);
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
        user_id: user.userId,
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
          ...(referenceList.length > 0 ? { references: referenceList } : {}),
        },
        status: "generating" as const,
        task_uuid: taskUUID,
        dimensions: `${width}x${height}`,
      })),
    )
    .select(COLUMNS);

  if (insertError || !inserted || inserted.length !== tasks.length) {
    console.error(
      "runware generate: persist failed",
      insertError?.message ?? "unexpected row count",
    );
    if (inserted && inserted.length > 0) {
      await discardRows(inserted.map((row) => row.id as string), user.userId);
    }
    await removeReferenceObjects(attachmentPaths);
    return jsonError("Não foi possível registrar a geração.", 500);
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
      console.error("runware generate: acknowledgement unresolved", errorMessage(error));
    } else {
      // Definitive refusal: nothing was dispatched, so the placeholder rows go away.
      await discardRows(inserted.map((row) => row.id as string), user.userId);
      if (error instanceof RunwareApiError) {
        if (error.status === 401) return jsonError("Chave Runware inválida.", 422);
        console.error("runware generate: dispatch failed", error.message);
        return jsonError("Falha na geração.", 502, error.detail);
      }
      console.error("runware generate: dispatch failed", errorMessage(error));
      return jsonError("Falha na geração.", 502);
    }
  }

  const { error: touchError } = await admin
    .from("projects")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", projectId)
    .eq("owner_id", user.userId);
  if (touchError) console.error("runware generate: project touch failed", touchError.message);

  const generations = inserted.map((row) =>
    toGenerationItem(row as GenerationSource, new Map<string, string>()),
  );
  // Paid for but not yet resolved: the rows survive a page reload and the poller picks them up.
  return NextResponse.json({ generations }, { status: 202, headers: NO_STORE });
}
