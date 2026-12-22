import { defineMessages } from "../define.ts";

// Option labels (kinds and statuses) come from src/lib/element-filters.ts (locale-aware).
const ptBR = {
  filter: "Filtrar",
  filterActive: (count: number) => `Filtrar, ${count} filtro(s) ativo(s)`,
  sectionStatus: "Status",
  sectionKind: "Tipo",
  clearFilters: "Limpar filtros",
};

export const elementFilterMenuMessages = defineMessages(ptBR, {
  "en-US": {
    filter: "Filter",
    filterActive: (count: number) =>
      count === 1 ? "Filter, 1 active filter" : `Filter, ${count} active filters`,
    sectionStatus: "Status",
    sectionKind: "Type",
    clearFilters: "Clear filters",
  },
  "es-ES": {
    filter: "Filtrar",
    filterActive: (count: number) =>
      count === 1 ? "Filtrar, 1 filtro activo" : `Filtrar, ${count} filtros activos`,
    sectionStatus: "Estado",
    sectionKind: "Tipo",
    clearFilters: "Borrar filtros",
  },
});
