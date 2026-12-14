import type { ModelInputSpec, ModelRequestSpec } from "@/types";

type JsonObject = Record<string, unknown>;

function asObject(value: unknown): JsonObject | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return value as JsonObject;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function stringEnum(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

function propertyMap(item: JsonObject, group: string): JsonObject {
  const properties = asObject(item.properties);
  const groupSchema = properties ? asObject(properties[group]) : null;
  return asObject(groupSchema?.properties) ?? {};
}

function parseInputSpec(schema: unknown): ModelInputSpec {
  const input = asObject(schema);
  const type = input?.type === "array" ? "array" : "string";
  const minItems = asNumber(input?.minItems);
  const maxItems = asNumber(input?.maxItems);
  return {
    type,
    ...(minItems === undefined ? {} : { minItems }),
    ...(maxItems === undefined ? {} : { maxItems }),
  };
}

/**
 * Extracts what a model needs to build its request payload from its public
 * `RequestBody.items` schema. Pure, so it can be verified without network.
 */
export function parseRequestSpec(
  item: Record<string, unknown> | null | undefined,
): ModelRequestSpec {
  if (!item) {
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

  const inputs: Record<string, ModelInputSpec> = {};
  for (const [name, schema] of Object.entries(propertyMap(item, "inputs"))) {
    inputs[name] = parseInputSpec(schema);
  }

  const settings = propertyMap(item, "settings");
  const quality = asObject(settings.quality);
  const providerSettings = propertyMap(item, "providerSettings");

  const properties = asObject(item.properties) ?? {};
  const resolution = asObject(properties.resolution);
  const outputFormat = asObject(properties.outputFormat);
  const deliveryMethod = asObject(properties.deliveryMethod);
  const positivePrompt = asObject(properties.positivePrompt);

  return {
    inputs,
    settings: Object.keys(settings),
    settingsQuality: quality ? stringEnum(quality.enum) : null,
    providerSettings: Object.keys(providerSettings),
    resolutions: stringEnum(resolution?.enum),
    outputFormats: stringEnum(outputFormat?.enum),
    deliveryMethods: stringEnum(deliveryMethod?.enum),
    defaultDelivery: asString(deliveryMethod?.default),
    promptDescription: asString(positivePrompt?.description),
  };
}

/**
 * `x-modes` may arrive as a single object instead of an array (Qwen edit
 * models). Normalizes both shapes to an array.
 */
export function normalizeModes(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  const single = asObject(raw);
  return single ? [single] : [];
}
