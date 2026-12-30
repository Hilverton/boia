import type { Locale } from "./config.ts";

/**
 * One namespace of UI text. pt-BR is the source: the other locales must have
 * exactly the same keys. Use functions for interpolation and plurals.
 */
export function defineMessages<T extends object>(
  ptBR: T,
  others: { "en-US": NoInfer<T>; "es-ES": NoInfer<T> }
): Record<Locale, T> {
  return { "pt-BR": ptBR, ...others };
}
