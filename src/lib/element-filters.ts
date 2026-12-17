import type { ElementTag } from "@/types";

export type ElementKindFilter = "all" | ElementTag["kind"];
export type ElementStatusFilter = "all" | Exclude<ElementTag["status"], "">;

export interface ElementFilterState {
  kind: ElementKindFilter;
  status: ElementStatusFilter;
  projectId: string | "all";
}

export const DEFAULT_ELEMENT_FILTERS: ElementFilterState = {
  kind: "all",
  status: "all",
  projectId: "all",
};

export const ELEMENT_KIND_OPTIONS = [
  { value: "all", label: "Todos" },
  { value: "personagem", label: "Personagens" },
  { value: "local", label: "Locações" },
  { value: "adereco", label: "Objetos" },
] as const satisfies ReadonlyArray<{ value: ElementKindFilter; label: string }>;

export const ELEMENT_STATUS_OPTIONS = [
  { value: "all", label: "Todos", color: "#8F8F8F" },
  { value: "Sem status", label: "Sem status", color: "#8F8F8F" },
  { value: "andamento", label: "Em andamento", color: "#3B82F6" },
  { value: "Precisa de revisão", label: "Precisa de revisão", color: "#F5A524" },
  { value: "aprovado", label: "Aprovado", color: "#3ECF8E" },
  { value: "Rejeitado", label: "Rejeitado", color: "#EF4444" },
] as const satisfies ReadonlyArray<{
  value: ElementStatusFilter;
  label: string;
  color: string;
}>;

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
  return (
    (state.kind !== "all" ? 1 : 0) +
    (state.status !== "all" ? 1 : 0) +
    (state.projectId !== "all" ? 1 : 0)
  );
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
    if (
      state.projectId !== "all" &&
      !(element.projectIds ?? []).includes(state.projectId)
    ) {
      return false;
    }
    if (!search) return true;
    return (
      element.name.toLowerCase().includes(search) ||
      element.triggerTag.toLowerCase().includes(search) ||
      (element.description?.toLowerCase().includes(search) ?? false)
    );
  });
}
