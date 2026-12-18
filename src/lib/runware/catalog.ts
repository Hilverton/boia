import "server-only";

import { cacheLife } from "next/cache";
import { z } from "zod";

import type {
  ModelSizeOption,
  RunwareModel,
  RunwareModelSchema,
  VideoSchema,
} from "@/types";

import { normalizeModes, parseRequestSpec } from "./request-spec";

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
  // An empty result means the upstream shape drifted: fail (not cached) instead
  // of caching an empty catalog for 6 hours.
  if (models.length === 0) throw new Error("Runware catalog: no valid entries");
  return models;
}

// looseObject keeps keys we do not name (sale prices, add-ons...) instead of
// silently dropping them. `rates` is optional: ~1/3 of models only publish
// `measured` or `examples` prices.
const rateSchema = z.looseObject({
  amount: z.number(),
  unit: z.string(),
  display: z.string(),
  label: z.string().optional(),
  after: z.number().optional(),
});
const sampleSchema = z.looseObject({
  configuration: z.string(),
  price: z.number(),
});
const pricingSchema = z.looseObject({
  currency: z.string(),
  basis: z.string().optional(),
  rates: z.array(rateSchema).optional(),
  measured: z.array(sampleSchema).optional(),
  examples: z.array(sampleSchema).optional(),
});
const modeSchema = z.looseObject({
  id: z.string(),
  inputs: z.array(z.string()).default([]),
  frames: z.array(z.string()).optional(),
  frameCount: z.number().optional(),
});
const constraintSchema = z.looseObject({
  operation: z.string(),
  parameters: z.array(z.string()),
  scope: z.string().optional(),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
  // Conditional constraint: applies only when this condition holds.
  when: z.record(z.string(), z.unknown()).optional(),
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

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function greatestCommonDivisor(a: number, b: number): number {
  return b === 0 ? a : greatestCommonDivisor(b, a % b);
}

function parseDuration(raw: unknown): VideoSchema["duration"] {
  if (!raw || typeof raw !== "object") return null;
  const duration = raw as Record<string, unknown>;

  const branches = Array.isArray(duration.oneOf)
    ? duration.oneOf.filter((b): b is Record<string, unknown> => !!b && typeof b === "object")
    : [];

  const ownEnum = Array.isArray(duration.enum) ? duration.enum : undefined;
  const branchEnum = branches.find((b) => Array.isArray(b.enum))?.enum;
  const enumSource = ownEnum ?? (Array.isArray(branchEnum) ? branchEnum : []);

  const enumValues = [
    ...new Set(
      enumSource.filter(
        (value): value is number => typeof value === "number" && Number.isFinite(value),
      ),
    ),
  ].sort((a, b) => a - b);

  // Numeric range branch, e.g. HappyWan's oneOf [{minimum: 2, maximum: 45}, {const: "auto"}].
  const rangeBranch = branches.find(
    (b) => asNumber(b.minimum) !== undefined && asNumber(b.maximum) !== undefined,
  );

  const min =
    asNumber(duration.minimum) ??
    (rangeBranch ? asNumber(rangeBranch.minimum) : undefined) ??
    enumValues[0] ??
    0;
  const max =
    asNumber(duration.maximum) ??
    (rangeBranch ? asNumber(rangeBranch.maximum) : undefined) ??
    enumValues[enumValues.length - 1];
  if (max === undefined) return null;

  const step =
    enumValues.length > 1
      ? enumValues
          .slice(1)
          .reduce((step, value, index) => greatestCommonDivisor(step, value - enumValues[index]), 0) || 1
      : 1;

  const rawDefault =
    asNumber(duration.default) ??
    (rangeBranch ? asNumber(rangeBranch.default) : undefined) ??
    enumValues[0] ??
    min;
  const clamped = Math.min(max, Math.max(min, rawDefault));
  const snapped = step > 1 ? min + Math.round((clamped - min) / step) * step : clamped;

  return {
    min,
    max,
    default: Math.min(max, Math.max(min, snapped)),
    step,
  };
}

/**
 * Extracts the video-specific constraints from a model's request `properties`.
 * Pure so it can be verified against the public schema without network or cache.
 */
export function parseVideoSchema(
  properties: Record<string, unknown> | null | undefined,
): VideoSchema | null {
  if (!properties) return null;

  const parsedDuration = parseDuration(properties.duration);

  const resolution = properties.resolution as { enum?: unknown } | undefined;
  const resolutions = Array.isArray(resolution?.enum)
    ? resolution.enum.filter((value): value is string => typeof value === "string")
    : [];

  // No video-related property at all: this is not a video schema.
  if (!parsedDuration && resolutions.length === 0 && !("duration" in properties) && !("resolution" in properties)) {
    return null;
  }
  return { duration: parsedDuration, resolutions };
}

export async function isKnownModel(id: string): Promise<boolean> {
  return MODEL_ID_PATTERN.test(id) && (await getCatalog()).some((m) => m.id === id);
}

/** Schema and pricing of one model. Call only after isKnownModel(id). */
export async function getModelSchema(id: string): Promise<RunwareModelSchema> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 21_600, expire: 86_400 });

  // Callers must check the id against the catalog first (see isKnownModel):
  // an unknown id must not create a cache entry.
  const model = (await getCatalog()).find((m) => m.id === id);
  if (!model) throw new Error("Runware schema: id not in catalog");

  const raw = (await fetchJson(`${SCHEMA_BASE}${model.id}/schema.json`)) as {
    info?: Record<string, unknown>;
    components?: { schemas?: { RequestBody?: { items?: Record<string, unknown> } } };
  };

  const info = raw.info ?? {};
  const item = raw.components?.schemas?.RequestBody?.items ?? {};
  const properties = (item.properties as Record<string, unknown> | undefined) ?? {};

  const pricing = pricingSchema.safeParse(info["x-pricing"]);
  const modes = z.array(modeSchema).safeParse(normalizeModes(info["x-modes"]));
  const constraints = z.array(constraintSchema).safeParse(item["x-constraints"]);

  return {
    id: model.id,
    air: model.air,
    name: model.name,
    pricing: pricing.success ? pricing.data : null,
    modes: modes.success ? modes.data : [],
    constraints: constraints.success ? constraints.data : [],
    sizes: parseSizes(item.allOf),
    properties: Object.keys(properties),
    video: parseVideoSchema(properties),
    request: parseRequestSpec(item),
  };
}
