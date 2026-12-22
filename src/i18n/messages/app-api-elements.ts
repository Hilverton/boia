import { defineMessages } from "../define.ts";

const ptBR = {
  notAuthenticated: "Não autenticado.",
  invalidElementData: "Dados do elemento inválidos.",
  invalidElement: "Elemento inválido.",
  notFound: "Elemento não encontrado.",
  loadFailed: "Não foi possível carregar os elementos.",
  saveFailed: "Não foi possível salvar o elemento.",
  updateFailed: "Não foi possível atualizar o elemento.",
  deleteFailed: "Não foi possível excluir o elemento.",
  invalidHandle: "Identificador inválido.",
  handleTaken: "Já existe um elemento com esse identificador.",
  maxImages: "Máximo de 8 imagens.",
  invalidImage: "Imagem inválida.",
};

export const apiElementsMessages = defineMessages(ptBR, {
  "en-US": {
    notAuthenticated: "Not signed in.",
    invalidElementData: "Invalid element data.",
    invalidElement: "Invalid element.",
    notFound: "Element not found.",
    loadFailed: "Could not load the elements.",
    saveFailed: "Could not save the element.",
    updateFailed: "Could not update the element.",
    deleteFailed: "Could not delete the element.",
    invalidHandle: "Invalid handle.",
    handleTaken: "An element with this handle already exists.",
    maxImages: "Maximum of 8 images.",
    invalidImage: "Invalid image.",
  },
  "es-ES": {
    notAuthenticated: "No has iniciado sesión.",
    invalidElementData: "Los datos del elemento no son válidos.",
    invalidElement: "Elemento no válido.",
    notFound: "Elemento no encontrado.",
    loadFailed: "No se pudieron cargar los elementos.",
    saveFailed: "No se pudo guardar el elemento.",
    updateFailed: "No se pudo actualizar el elemento.",
    deleteFailed: "No se pudo eliminar el elemento.",
    invalidHandle: "Identificador no válido.",
    handleTaken: "Ya existe un elemento con ese identificador.",
    maxImages: "Máximo de 8 imágenes.",
    invalidImage: "Imagen no válida.",
  },
});
