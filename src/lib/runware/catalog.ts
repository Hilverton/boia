import "server-only";

import { cacheLife } from "next/cache";
import { z } from "zod";

import type {
  Constraint,
  ModelPricing,
  ModelSizeOption,
  RunwareModel,
  RunwareModelSchema,
} from "@/types";

const CATALOG_URL = "https://runware.ai/docs/models/index.json";
const SCHEMA_BASE = "https://runware.ai/docs/models/";
const FETCH_TIMEOUT_MS = 15_000;

/** Model ids are URL path segments: allow only what the catalog really uses. */
export const MODEL_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/;

const catalogEntrySchema = z.object({
  id: z.string().regex(MODEL_ID_PATTERN),
  air: z.string().min(1),
  name: z.string().min(1),
  status: z.string(),
  capabilities: z.array(z.string()).default([]),
  creator: z.string().optional(),
  architecture: z.string().optional(),
});

const VIDEO_CAPS = new Set([
  "text-to-video",
  "image-to-video",
  "video-to-video",
  "audio-to-video",
]);
const IMAGE_CAPS = new Set([
  "text-to-image",
  "image-to-image",
  "edit",
  "inpaint",
  "upscale",
  "remove-background",
  "video-to-image",
]);

function outputKind(capabilities: string[]): RunwareModel["outputKind"] {
  if (capabilities.some((c) => VIDEO_CAPS.has(c))) return "video";
  if (capabilities.some((c) => IMAGE_CAPS.has(c))) return "image";
  return "other";
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`Runware docs request failed: ${response.status}`);
  }
  return response.json();
}

/** Public catalog, normalized. Cached for 6 hours. */
export async function getCatalog(): Promise<RunwareModel[]> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 21_600, expire: 86_400 });

  const raw = await fetchJson(CATALOG_URL);
  if (!Array.isArray(raw)) throw new Error("Runware catalog: unexpected shape");

  const models: RunwareModel[] = [];
  for (const item of raw) {
    const parsed = catalogEntrySchema.safeParse(item);
    // Skip entries we cannot trust instead of failing the whole catalog.
    if (!parsed.success) continue;
    const entry = parsed.data;
    models.push({ ...entry, outputKind: outputKind(entry.capabilities) });
  }
  return models;
}

const rateSchema = z.object({
  amount: z.number(),
  unit: z.string(),
  display: z.string(),
});
const pricingSchema = z.object({
  currency: z.string(),
  rates: z.array(rateSchema),
});
const modeSchema = z.object({
  id: z.string(),
  inputs: z.array(z.string()).default([]),
});
const constraintSchema = z.object({
  operation: z.string(),
  parameters: z.array(z.string()),
  scope: z.string().optional(),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
});

function parseSizes(allOf: unknown): ModelSizeOption[] {
  if (!Array.isArray(allOf)) return [];
  const sizes: ModelSizeOption[] = [];
  for (const rule of allOf) {
    const options = (rule as { then?: { oneOf?: unknown } })?.then?.oneOf;
    if (!Array.isArray(options)) continue;
    for (const option of options) {
      const o = option as {
        title?: unknown;
        properties?: { width?: { const?: unknown }; height?: { const?: unknown } };
      };
      const width = o.properties?.width?.const;
      const height = o.properties?.height?.const;
      if (
        typeof o.title === "string" &&
        typeof width === "number" &&
        typeof height === "number"
      ) {
        sizes.push({ title: o.title, width, height });
      }
    }
  }
  return sizes;
}

/** Schema and pricing of one model. `id` must already match MODEL_ID_PATTERN. */
export async function getModelSchema(
  id: string,
): Promise<RunwareModelSchema | null> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 21_600, expire: 86_400 });

  // Only ids present in the catalog are fetched: never build a URL from raw input.
  const model = (await getCatalog()).find((m) => m.id === id);
  if (!model) return null;

  const raw = (await fetchJson(`${SCHEMA_BASE}${model.id}/schema.json`)) as {
    info?: Record<string, unknown>;
    components?: { schemas?: { RequestBody?: { items?: Record<string, unknown> } } };
  };

  const info = raw.info ?? {};
  const item = raw.components?.schemas?.RequestBody?.items ?? {};

  const pricing = pricingSchema.safeParse(info["x-pricing"]);
  const modes = z.array(modeSchema).safeParse(info["x-modes"]);
  const constraints = z.array(constraintSchema).safeParse(item["x-constraints"]);

  return {
    id: model.id,
    air: model.air,
    name: model.name,
    pricing: pricing.success ? (pricing.data as ModelPricing) : null,
    modes: modes.success ? modes.data : [],
    constraints: constraints.success ? (constraints.data as Constraint[]) : [],
    sizes: parseSizes(item.allOf),
    properties: Object.keys((item.properties as object | undefined) ?? {}),
  };
}
