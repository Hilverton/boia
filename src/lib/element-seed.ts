import type { Locale } from "../i18n/config.ts";
import { elementSeedMessages } from "../i18n/messages/app-lib-element-seed.ts";

const HANDLE_TOKEN = /(?<![\w])@[A-Za-z0-9_-]+/g;
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;
const MAX_NAME_LENGTH = 40;
const MAX_NAME_WORDS = 4;
const MAX_DESCRIPTION_LENGTH = 1000;

/** Cuts to `max` UTF-16 units without leaving half of an emoji (a lone high surrogate). */
function cut(text: string, max: number): string {
  return text.slice(0, max).replace(/[\uD800-\uDBFF]$/, "");
}

/**
 * Suggests an element name from a generation prompt: drops `@handle` tokens,
 * keeps the first four words and capitalizes the first letter. `locale` only
 * changes the fallback used when the prompt has no words left.
 */
export function suggestElementName(prompt: string, locale: Locale = "pt-BR"): string {
  const withoutHandles = prompt.replace(HANDLE_TOKEN, "");
  const words = withoutHandles.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const trimmed = cut(words.slice(0, MAX_NAME_WORDS).join(" "), MAX_NAME_LENGTH).trimEnd();
  const withoutPunctuation = trimmed.replace(TRAILING_PUNCTUATION, "");
  if (!withoutPunctuation) return elementSeedMessages[locale].fallbackName;
  return withoutPunctuation.charAt(0).toUpperCase() + withoutPunctuation.slice(1);
}

/**
 * Suggests an element description from a generation prompt, capped at the
 * server limit of 1000 characters.
 */
export function suggestElementDescription(prompt: string): string {
  return cut(prompt.trim(), MAX_DESCRIPTION_LENGTH);
}
