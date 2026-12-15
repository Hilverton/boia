import { NextResponse } from "next/server";
import * as z from "zod";

import { STANDARD_SIZES } from "@/data/models";
import { validAttachments } from "@/lib/attachments";
import { getRunwareKey, requireUser } from "@/lib/dal";
import {
  GENERATIONS_BUCKET,
  imageExtensionFromContentType,
  isAllowedRunwareImageUrl,
  signPaths,
} from "@/lib/generations";
import { readLimited } from "@/lib/media-storage";
import { getCatalog, getModelSchema, MODEL_ID_PATTERN } from "@/lib/runware/catalog";
import { runwareFetch, RunwareApiError } from "@/lib/runware/client";
import { pickDimensions } from "@/lib/runware/dimensions";
import { buildImageTask } from "@/lib/runware/image-payload";
import { extractHandles } from "@/lib/runware/prompt-refs";
import { buildReferenceRequest, MAX_PROMPT_HANDLES } from "@/lib/runware/reference-request";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  AspectRatio,
  Constraint,
  ModelQuality,
  ModelRequestSpec,
  ModelSizeOption,
  RunwareModel,
} from "@/types";

export const maxDuration = 120;

const NO_STORE = { "Cache-Control": "private, no-store" };
// One deadline for the whole request, safely below maxDuration.
// Leaves ~35 s of the 120 s maxDuration for downloading, uploading and inserting.
const DEADLINE_MS = 85_000;
const BACKOFF_MS = [1_000, 2_000, 3_000, 5_000, 5_000];
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 15_000;
const UPLOAD_TIMEOUT_MS = 15_000;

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

interface GeneratedImage {
  imageUrl: string;
  seed: number | null;
  cost: number | null;
  width: number;
  height: number;
}

interface PersistedItem extends GeneratedImage {
  id: string;
  persisted: boolean;
}

interface StoredImage {
  imagePath: string | null;
  mediaSynced: boolean;
}

type Outcome = Omit<GeneratedImage, "width" | "height">;

interface RawResult {
  imageURL?: unknown;
  seed?: unknown;
  cost?: unknown;
  status?: unknown;
  message?: unknown;
}

class GenerationTimeoutError extends Error {
  constructor() {
    super("generation timed out");
    this.name = "GenerationTimeoutError";
  }
}

/** The payload builder refused the references or the quality the caller asked for. */
class ImageTaskError extends Error {
  constructor(
    readonly reason: "no-reference-input" | "reference-count" | "invalid-quality",
  ) {
    super(reason);
    this.name = "ImageTaskError";
  }
}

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

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Keeps successful image URLs and records the first `error` item, so paid results are not lost. */
function readOutcomes(data: unknown[], failures: string[]): Outcome[] {
  const outcomes: Outcome[] = [];
  for (const raw of data) {
    const item = (raw ?? {}) as RawResult;
    if (item.status === "error") {
      failures.push(typeof item.message === "string" ? item.message.slice(0, 300) : "");
      continue;
    }
    if (typeof item.imageURL === "string" && item.imageURL.startsWith("https://")) {
      outcomes.push({
        imageUrl: item.imageURL,
        seed: finiteNumber(item.seed),
        cost: finiteNumber(item.cost),
      });
    }
  }
  return outcomes;
}

function needsPolling(data: unknown[]): boolean {
  if (data.length === 0) return true;
  return data.some((raw) => (raw as RawResult | null)?.status === "processing");
}

function backoffDelay(attempt: number): number {
  return BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

/** Downloads a paid Runware image into the private bucket; failures fall back to the source URL. */
async function storeImage(
  imageUrl: string,
  userId: string,
  projectId: string,
): Promise<StoredImage> {
  const fallback: StoredImage = { imagePath: null, mediaSynced: false };
  if (!isAllowedRunwareImageUrl(imageUrl)) return fallback;

  let downloaded: Response;
  try {
    downloaded = await fetch(imageUrl, {
      redirect: "error",
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
  } catch {
    return fallback;
  }
  if (!downloaded.ok) return fallback;

  const extension = imageExtensionFromContentType(downloaded.headers.get("content-type"));
  if (!extension) return fallback;

  const declaredSize = Number(downloaded.headers.get("content-length"));
  if (Number.isFinite(declaredSize) && declaredSize > MAX_IMAGE_BYTES) return fallback;

  // Stream the body so a response without a (truthful) content-length cannot fill memory.
  const bytes = await readLimited(downloaded, MAX_IMAGE_BYTES);
  if (!bytes || bytes.byteLength === 0) return fallback;

  const contentType =
    extension === "png" ? "image/png" : extension === "jpg" ? "image/jpeg" : "image/webp";
  const imagePath = `${userId}/${projectId}/${crypto.randomUUID()}.${extension}`;
  const uploaded = await Promise.race([
    createAdminClient()
      .storage.from(GENERATIONS_BUCKET)
      .upload(imagePath, bytes, { contentType, upsert: false }),
    sleep(UPLOAD_TIMEOUT_MS).then(() => ({ error: { message: "upload timed out" } })),
  ]);

  if (uploaded.error) {
    console.error("runware generate: image upload failed", uploaded.error.message);
    return fallback;
  }
  return { imagePath, mediaSynced: true };
}

async function generate(
  apiKey: string,
  model: RunwareModel,
  prompt: string,
  aspectRatio: AspectRatio,
  quality: ModelQuality,
  count: number,
  spec: ModelRequestSpec | null,
  referenceUrls: string[],
  modelQuality: string | undefined,
  negativePrompt?: string,
): Promise<GeneratedImage[]> {
  const deadline = Date.now() + DEADLINE_MS;
  const [width, height] = await resolveDimensions(model.id, aspectRatio, quality);
  const taskUUID = crypto.randomUUID();
  const built = buildImageTask({
    air: model.air,
    taskUUID,
    positivePrompt: prompt,
    width,
    height,
    count,
    spec: spec ?? emptySpec(),
    referenceUrls,
    ...(modelQuality === undefined ? {} : { modelQuality }),
    ...(negativePrompt === undefined ? {} : { negativePrompt }),
  });
  if (!built.ok) throw new ImageTaskError(built.reason);
  const task = built.task;

  const remaining = () => Math.max(1_000, deadline - Date.now());
  const failures: string[] = [];

  let data = await runwareFetch(apiKey, [task], remaining());
  const outcomes = readOutcomes(data, failures);

  let attempt = 0;
  while (needsPolling(data) && !(outcomes.length > 0 && failures.length > 0)) {
    const delay = backoffDelay(attempt);
    if (Date.now() + delay >= deadline) throw new GenerationTimeoutError();
    await sleep(delay);
    data = await runwareFetch(
      apiKey,
      [{ taskType: "getResponse", taskUUID }],
      remaining(),
    );
    outcomes.push(...readOutcomes(data, failures));
    attempt += 1;
  }

  if (outcomes.length === 0 && failures.length > 0) {
    throw new RunwareApiError(502, undefined, failures[0] || undefined);
  }

  // One task has a single size; drop duplicate URLs if a poll repeats an item.
  const seen = new Set<string>();
  return outcomes
    .filter((outcome) => {
      if (seen.has(outcome.imageUrl)) return false;
      seen.add(outcome.imageUrl);
      return true;
    })
    .map((outcome) => ({ ...outcome, width, height }));
}

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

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

  if (spec && (handles.length > 0 || attachments.length > 0)) {
    const references = await buildReferenceRequest({
      userId: user.userId,
      prompt,
      attachments,
      spec,
      constraints,
      ignoreMissing,
    });
    if (!references.ok) {
      return jsonError(references.error, references.status, references.detail);
    }
    positivePrompt = references.positivePrompt;
    referenceUrls = references.referenceUrls;
  }

  // A schema that does not declare negativePrompt ignores the value silently.
  const negativeForTask =
    acceptsNegativePrompt && negativePrompt ? negativePrompt : undefined;

  try {
    const items = await generate(
      credential.key,
      model,
      positivePrompt,
      aspectRatio,
      quality,
      count,
      spec,
      referenceUrls,
      modelQuality,
      negativeForTask,
    );
    if (items.length === 0) return jsonError("Falha na geração.", 502);

    const stored: Array<GeneratedImage & StoredImage> = await Promise.all(
      items.map(async (item) => ({
        ...item,
        ...(await storeImage(item.imageUrl, user.userId, projectId)),
      })),
    );

    const signed = await signPaths(
      user.userId,
      stored.map((item) => item.imagePath).filter((path): path is string => path !== null),
    );

    const responseItems: PersistedItem[] = await Promise.all(
      stored.map(async (item) => {
        const { data: inserted, error: insertError } = await createAdminClient()
          .from("generations")
          .insert({
            user_id: user.userId,
            project_id: projectId,
            type: "image",
            prompt,
            negative_prompt: negativeForTask ?? null,
            model_key: modelId,
            air: model.air,
            aspect_ratio: aspectRatio,
            quality,
            params: { width: item.width, height: item.height, count },
            status: "ready",
            image_path: item.imagePath,
            image_url: item.imageUrl,
            media_synced: item.mediaSynced,
            dimensions: `${item.width}x${item.height}`,
            seed: item.seed,
            cost_usd: item.cost,
          })
          .select("id")
          .single();

        const imageUrl = item.imagePath
          ? (signed.get(item.imagePath) ?? item.imageUrl)
          : item.imageUrl;
        const base = {
          imageUrl,
          seed: item.seed,
          cost: item.cost,
          width: item.width,
          height: item.height,
        };

        if (insertError || !inserted) {
          console.error("runware generate: persist failed", insertError?.message ?? "unknown");
          return { ...base, id: crypto.randomUUID(), persisted: false };
        }
        return { ...base, id: inserted.id, persisted: true };
      }),
    );

    const { error: touchError } = await createAdminClient()
      .from("projects")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", projectId)
      .eq("owner_id", user.userId);
    if (touchError) console.error("runware generate: project touch failed", touchError.message);

    return NextResponse.json({ items: responseItems }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof GenerationTimeoutError) {
      return jsonError("A geração demorou demais.", 504);
    }
    if (error instanceof ImageTaskError) {
      if (error.reason === "invalid-quality") {
        return jsonError("Qualidade inválida para este modelo.", 400);
      }
      return jsonError(
        "Este modelo não aceita essa quantidade de imagens de referência.",
        422,
      );
    }
    if (error instanceof RunwareApiError) {
      if (error.status === 504) return jsonError("A geração demorou demais.", 504);
      if (error.status === 401) return jsonError("Chave Runware inválida.", 422);
      console.error("runware generate: failed", error.message);
      return jsonError("Falha na geração.", 502, error.detail);
    }
    console.error(
      "runware generate: unavailable",
      error instanceof Error ? error.message : "unknown",
    );
    return jsonError("Falha na geração.", 502);
  }
}
