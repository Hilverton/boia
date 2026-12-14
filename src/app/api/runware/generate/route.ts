import { NextResponse } from "next/server";
import * as z from "zod";

import { STANDARD_SIZES } from "@/data/models";
import { getRunwareKey, requireUser } from "@/lib/dal";
import { getCatalog, getModelSchema, MODEL_ID_PATTERN } from "@/lib/runware/catalog";
import { runwareFetch, RunwareApiError } from "@/lib/runware/client";
import { pickDimensions } from "@/lib/runware/dimensions";
import type { AspectRatio, ModelQuality, ModelSizeOption, RunwareModel } from "@/types";

export const maxDuration = 120;

const NO_STORE = { "Cache-Control": "private, no-store" };
// One deadline for the whole request, safely below maxDuration.
const DEADLINE_MS = 100_000;
const BACKOFF_MS = [1_000, 2_000, 3_000, 5_000, 5_000];

const aspectRatios = Object.keys(STANDARD_SIZES["1K"]) as [AspectRatio, ...AspectRatio[]];

const generateSchema = z.object({
  modelId: z.string().regex(MODEL_ID_PATTERN),
  prompt: z.string().trim().min(1).max(4000),
  aspectRatio: z.enum(aspectRatios),
  quality: z.enum(["1K", "2K", "4K"]),
  count: z.number().int().min(1).max(4),
});

interface GeneratedImage {
  imageUrl: string;
  seed: number | null;
  cost: number | null;
  width: number;
  height: number;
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

async function generate(
  apiKey: string,
  model: RunwareModel,
  prompt: string,
  aspectRatio: AspectRatio,
  quality: ModelQuality,
  count: number,
): Promise<GeneratedImage[]> {
  const deadline = Date.now() + DEADLINE_MS;
  const [width, height] = await resolveDimensions(model.id, aspectRatio, quality);
  const taskUUID = crypto.randomUUID();
  const task = {
    taskType: "imageInference",
    taskUUID,
    model: model.air,
    positivePrompt: prompt,
    width,
    height,
    numberResults: count,
    outputType: "URL",
    includeCost: true,
  };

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

  const { modelId, prompt, aspectRatio, quality, count } = parsed.data;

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

  try {
    const items = await generate(
      credential.key,
      model,
      prompt,
      aspectRatio,
      quality,
      count,
    );
    if (items.length === 0) return jsonError("Falha na geração.", 502);
    return NextResponse.json({ items }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof GenerationTimeoutError) {
      return jsonError("A geração demorou demais.", 504);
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
