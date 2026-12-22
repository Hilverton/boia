import { defineMessages } from "../define.ts";

const ptBR = {
  outputImage: "Imagem",
  outputVideo: "Vídeo",
  // Kept byte-for-byte from the pt-BR source; it does not pluralize.
  materialsCount: (count: number) => `${count} materiais`,
  use: "Usar",
  edit: "Editar",
  deleteSkill: "Excluir skill",
  deleteSkillLabel: (name: string) => `Excluir ${name}`,
  deleteConfirmTitle: (name: string) => `Excluir ${name}?`,
  deleteConfirmBody: "A skill e os materiais dela saem da conta. Não dá para desfazer.",
  cancel: "Cancelar",
  delete: "Excluir",
  searchPlaceholder: "Buscar skills...",
  searchLabel: "Buscar skills",
  createSkill: "Criar skill",
  retry: "Tentar de novo",
  dismissErrorLabel: "Fechar aviso",
  close: "Fechar",
  emptyTitle: "Você ainda não tem skills",
  noResultsTitle: "Nenhuma skill encontrada",
  emptyBody:
    "Crie a sua primeira receita: um prompt pronto, materiais de exemplo e o guia de quando usar.",
  noResultsBody: "Tente outro termo de busca.",
};

export const skillsViewMessages = defineMessages(ptBR, {
  "en-US": {
    outputImage: "Image",
    outputVideo: "Video",
    materialsCount: (count: number) =>
      count === 1 ? "1 material" : `${count} materials`,
    use: "Use",
    edit: "Edit",
    deleteSkill: "Delete skill",
    deleteSkillLabel: (name: string) => `Delete ${name}`,
    deleteConfirmTitle: (name: string) => `Delete ${name}?`,
    deleteConfirmBody:
      "The skill and its materials will be removed from your account. This can't be undone.",
    cancel: "Cancel",
    delete: "Delete",
    searchPlaceholder: "Search skills...",
    searchLabel: "Search skills",
    createSkill: "Create skill",
    retry: "Try again",
    dismissErrorLabel: "Dismiss message",
    close: "Close",
    emptyTitle: "You don't have any skills yet",
    noResultsTitle: "No skills found",
    emptyBody:
      "Create your first recipe: a ready-made prompt, sample materials and a guide on when to use it.",
    noResultsBody: "Try another search term.",
  },
  "es-ES": {
    outputImage: "Imagen",
    outputVideo: "Vídeo",
    materialsCount: (count: number) =>
      count === 1 ? "1 material" : `${count} materiales`,
    use: "Usar",
    edit: "Editar",
    deleteSkill: "Eliminar skill",
    deleteSkillLabel: (name: string) => `Eliminar ${name}`,
    deleteConfirmTitle: (name: string) => `¿Eliminar ${name}?`,
    deleteConfirmBody:
      "La skill y sus materiales se eliminarán de tu cuenta. No se puede deshacer.",
    cancel: "Cancelar",
    delete: "Eliminar",
    searchPlaceholder: "Buscar skills...",
    searchLabel: "Buscar skills",
    createSkill: "Crear skill",
    retry: "Intentar de nuevo",
    dismissErrorLabel: "Cerrar aviso",
    close: "Cerrar",
    emptyTitle: "Todavía no tienes ninguna skill",
    noResultsTitle: "No se encontraron skills",
    emptyBody:
      "Crea tu primera receta: un prompt listo, materiales de ejemplo y una guía sobre cuándo usarla.",
    noResultsBody: "Prueba con otro término de búsqueda.",
  },
});
