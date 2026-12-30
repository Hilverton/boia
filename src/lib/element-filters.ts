import type { ElementTag } from "@/types";

import type { Locale } from "../i18n/config.ts";
import { elementFilterMessages } from "../i18n/messages/app-lib-element-filters.ts";

export type ElementKindFilter = "all" | ElementTag["kind"];
export type ElementStatusFilter = "all" | Exclude<ElementTag["status"], "">;

export interface ElementFilterState {
  kind: ElementKindFilter;
  status: ElementStatusFilter;
}

export const DEFAULT_ELEMENT_FILTERS: ElementFilterState = {
  kind: "all",
  status: "all",
};

/** Kind filter options, labelled in `locale`. The values are stored keys and never change. */
export function elementKindOptions(locale: Locale = "pt-BR") {
  const t = elementFilterMessages[locale];
  return [
    { value: "all", label: t.all },
    { value: "personagem", label: t.kindCharacter },
    { value: "local", label: t.kindLocation },
    { value: "adereco", label: t.kindObject },
  ] as const satisfies ReadonlyArray<{ value: ElementKindFilter; label: string }>;
}

/** Status filter options, labelled in `locale`. The values are stored keys and never change. */
export function elementStatusOptions(locale: Locale = "pt-BR") {
  const t = elementFilterMessages[locale];
  return [
    { value: "all", label: t.all, color: "#8F8F8F" },
    { value: "Sem status", label: t.statusNone, color: "#8F8F8F" },
    { value: "andamento", label: t.statusInProgress, color: "#3B82F6" },
    { value: "Precisa de revisão", label: t.statusNeedsReview, color: "#F5A524" },
    { value: "aprovado", label: t.statusApproved, color: "#3ECF8E" },
    { value: "Rejeitado", label: t.statusRejected, color: "#EF4444" },
  ] as const satisfies ReadonlyArray<{
    value: ElementStatusFilter;
    label: string;
    color: string;
  }>;
}

export const ELEMENT_KIND_OPTIONS = elementKindOptions("pt-BR");
export const ELEMENT_STATUS_OPTIONS = elementStatusOptions("pt-BR");

/** Display label of an element's stored kind; the value itself is returned when unknown. */
export function elementKindLabel(kind: ElementTag["kind"], locale: Locale = "pt-BR"): string {
  return elementKindOptions(locale).find((option) => option.value === kind)?.label ?? kind;
}

/** Display label of an element's stored status ("" reads as "Sem status"). */
export function elementStatusLabel(
  status: ElementTag["status"],
  locale: Locale = "pt-BR",
): string {
  const value = status || "Sem status";
  return elementStatusOptions(locale).find((option) => option.value === value)?.label ?? value;
}

const STATUS_COLOR = new Map<string, string>(
  ELEMENT_STATUS_OPTIONS.map((option) => [option.value, option.color]),
);

/** An empty status from older rows is the same as "Sem status". */
export function elementStatusOf(element: ElementTag): Exclude<ElementTag["status"], ""> {
  return element.status || "Sem status";
}

export function elementStatusColor(status: ElementTag["status"]): string {
  return STATUS_COLOR.get(status || "Sem status") ?? "#8F8F8F";
}

export function activeElementFilterCount(state: ElementFilterState): number {
  return (state.kind !== "all" ? 1 : 0) + (state.status !== "all" ? 1 : 0);
}

export function applyElementFilters(
  elements: ElementTag[],
  state: ElementFilterState,
  query: string,
): ElementTag[] {
  const search = query.trim().toLowerCase();
  return elements.filter((element) => {
    if (state.kind !== "all" && element.kind !== state.kind) return false;
    if (state.status !== "all" && elementStatusOf(element) !== state.status) return false;
    if (!search) return true;
    return (
      element.name.toLowerCase().includes(search) ||
      element.triggerTag.toLowerCase().includes(search) ||
      (element.description?.toLowerCase().includes(search) ?? false)
    );
  });
}
