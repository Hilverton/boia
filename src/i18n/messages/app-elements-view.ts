import { defineMessages } from "../define.ts";

// Filter chip and status labels come from src/lib/element-filters.ts (locale-aware).
// The card kind label is singular, so it stays here.
const ptBR = {
  kindCharacter: "Personagem",
  kindLocation: "Locação",
  kindObject: "Objeto",
  kindFallback: "Elemento",
  searchPlaceholder: "Buscar...",
  addNew: "Adicionar novo",
  emptyTitle: "Nenhum elemento encontrado",
  emptyBody:
    'Clique em "Adicionar novo" para cadastrar personagens, cenários ou objetos de referência consistente.',
  insertTag: "Inserir tag no prompt",
  previousImage: "Imagem anterior",
  nextImage: "Próxima imagem",
};

export const elementsViewMessages = defineMessages(ptBR, {
  "en-US": {
    kindCharacter: "Character",
    kindLocation: "Location",
    kindObject: "Object",
    kindFallback: "Element",
    searchPlaceholder: "Search...",
    addNew: "Add new",
    emptyTitle: "No elements found",
    emptyBody:
      'Click "Add new" to add characters, locations or objects for consistent reference.',
    insertTag: "Insert tag into prompt",
    previousImage: "Previous image",
    nextImage: "Next image",
  },
  "es-ES": {
    kindCharacter: "Personaje",
    kindLocation: "Localización",
    kindObject: "Objeto",
    kindFallback: "Elemento",
    searchPlaceholder: "Buscar...",
    addNew: "Añadir nuevo",
    emptyTitle: "No se encontraron elementos",
    emptyBody:
      'Haz clic en "Añadir nuevo" para registrar personajes, escenarios u objetos de referencia coherentes.',
    insertTag: "Insertar etiqueta en el prompt",
    previousImage: "Imagen anterior",
    nextImage: "Imagen siguiente",
  },
});
