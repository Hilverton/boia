import type { Constraint, ModelInputSpec } from "@/types";

import type { Locale } from "../../i18n/config.ts";
import { runwareConstraintsMessages } from "../../i18n/messages/app-lib-runware-constraints.ts";

export interface ImageFacts {
  bytes?: number;
  width?: number;
  height?: number;
}

export interface ConstraintViolation {
  operation: "fileSize" | "width" | "height" | "area" | "ratio";
  index: number;
  limit: number;
  actual: number;
  bound: "minimum" | "maximum";
  message: string;
}

type Operation = ConstraintViolation["operation"];

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Evaluates the `when` clause of a constraint against a flat context.
 * Only the `in` and `present` shapes are understood; every other shape
 * never matches, so the constraint is skipped.
 */
function matchesWhen(
  when: unknown,
  context: Record<string, unknown> | undefined,
): boolean {
  if (!context) return false;
  if (!isPlainObject(when)) return false;

  const inClause = when.in;
  if (isPlainObject(inClause)) {
    for (const [path, expected] of Object.entries(inClause)) {
      if (!Array.isArray(expected)) return false;
      const value = context[path];
      if (!expected.some((candidate) => candidate === value)) return false;
    }
    return true;
  }

  const present = when.present;
  if (Array.isArray(present)) {
    return present.every(
      (path) =>
        typeof path === "string" && context[path] !== undefined,
    );
  }

  return false;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Resolves the operation a constraint declares into the value it compares.
 * Returns undefined when the operation is not one this validator measures
 * (fileFormat, duration, shortSide...) or when the facts needed for the
 * measurement are missing, so the check is skipped for that image.
 */
function measureConstraint(
  operation: string,
  image: ImageFacts,
): { operation: Operation; value: number } | undefined {
  switch (operation) {
    case "fileSize":
      return isFiniteNumber(image.bytes)
        ? { operation, value: image.bytes }
        : undefined;
    case "width":
      return isFiniteNumber(image.width)
        ? { operation, value: image.width }
        : undefined;
    case "height":
      return isFiniteNumber(image.height)
        ? { operation, value: image.height }
        : undefined;
    case "area":
      return isFiniteNumber(image.width) && isFiniteNumber(image.height)
        ? { operation, value: image.width * image.height }
        : undefined;
    case "ratio": {
      if (!isFiniteNumber(image.width) || !isFiniteNumber(image.height)) {
        return undefined;
      }
      return image.height === 0
        ? undefined
        : { operation, value: image.width / image.height };
    }
    default:
      return undefined;
  }
}

type ConstraintMessages = (typeof runwareConstraintsMessages)[Locale];

function unit(operation: Operation): string {
  switch (operation) {
    case "fileSize":
      return "bytes";
    case "width":
    case "height":
      return "px";
    case "area":
      return "px²";
    case "ratio":
      return "";
  }
}

function buildMessage(
  t: ConstraintMessages,
  operation: Operation,
  index: number,
  bound: "minimum" | "maximum",
  limit: number,
  actual: number,
): string {
  const position = index + 1;
  const what = t.operations[operation];
  const suffix = unit(operation) ? ` ${unit(operation)}` : "";
  if (bound === "minimum") {
    return t.belowMinimum(position, what, `${actual}${suffix}`, `${limit}${suffix}`);
  }
  return t.aboveMaximum(position, what, `${actual}${suffix}`, `${limit}${suffix}`);
}

/**
 * Validates input images against the `x-constraints` a model's schema
 * declares for that input. `locale` only changes the `message` text of each violation.
 */
export function validateInputImages(
  constraints: Constraint[],
  inputKey: string,
  images: ImageFacts[],
  context?: Record<string, unknown>,
  locale: Locale = "pt-BR",
): ConstraintViolation[] {
  const t = runwareConstraintsMessages[locale];
  const parameter = `inputs.${inputKey}`;
  const applicable: {
    operation: string;
    minimum?: number;
    maximum?: number;
  }[] = [];

  for (const constraint of constraints) {
    if (!Array.isArray(constraint.parameters)) continue;
    if (!constraint.parameters.includes(parameter)) continue;
    if (constraint.scope !== undefined && constraint.scope !== "each") {
      continue;
    }
    if (constraint.when !== undefined) {
      if (!matchesWhen(constraint.when, context)) continue;
    }

    const hasMinimum = isFiniteNumber(constraint.minimum);
    const hasMaximum = isFiniteNumber(constraint.maximum);
    if (!hasMinimum && !hasMaximum) continue;

    applicable.push({
      operation: constraint.operation,
      ...(hasMinimum ? { minimum: constraint.minimum as number } : {}),
      ...(hasMaximum ? { maximum: constraint.maximum as number } : {}),
    });
  }

  const violations: ConstraintViolation[] = [];
  for (let index = 0; index < images.length; index += 1) {
    for (const rule of applicable) {
      const measured = measureConstraint(rule.operation, images[index]);
      if (measured === undefined) continue;
      const { operation, value: actual } = measured;

      if (rule.minimum !== undefined && actual < rule.minimum) {
        violations.push({
          operation,
          index,
          limit: rule.minimum,
          actual,
          bound: "minimum",
          message: buildMessage(
            t,
            operation,
            index,
            "minimum",
            rule.minimum,
            actual,
          ),
        });
      }
      if (rule.maximum !== undefined && actual > rule.maximum) {
        violations.push({
          operation,
          index,
          limit: rule.maximum,
          actual,
          bound: "maximum",
          message: buildMessage(
            t,
            operation,
            index,
            "maximum",
            rule.maximum,
            actual,
          ),
        });
      }
    }
  }

  return violations;
}

/**
 * Facts for each attachment in order. An attachment whose format could not be
 * read gets no measured facts, so the validator skips it (and the model decides)
 * without shifting the position of the other images in violation messages.
 */
export function attachmentImageFacts(
  attachments: readonly string[],
  factsFromDataUrl: (dataUrl: string) => ImageFacts | null,
): ImageFacts[] {
  return attachments.map((attachment) => factsFromDataUrl(attachment) ?? {});
}

/**
 * Caps an input list at the `maxItems` the model's schema declares and
 * reports whether the result is short of the declared `minItems`.
 */
export function limitInputCount<T>(
  items: T[],
  spec: ModelInputSpec | undefined,
): { items: T[]; truncated: boolean; belowMin: boolean } {
  const maxItems = spec?.maxItems;
  const limited =
    maxItems === undefined || maxItems === null
      ? items.slice()
      : items.slice(0, maxItems);
  const truncated =
    maxItems === undefined || maxItems === null
      ? false
      : items.length > maxItems;
  const minItems = spec?.minItems;
  const belowMin =
    minItems !== undefined && minItems !== null && limited.length < minItems;
  return { items: limited, truncated, belowMin };
}
