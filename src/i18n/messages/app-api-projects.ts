import { defineMessages } from "../define.ts";

const ptBR = {
  notAuthenticated: "Não autenticado.",
  invalidProject: "Projeto inválido.",
  invalidProjectData: "Dados do projeto inválidos.",
  loadFailed: "Não foi possível carregar os projetos.",
  createFailed: "Não foi possível criar o projeto.",
  updateFailed: "Não foi possível atualizar o projeto.",
  deleteFailed: "Não foi possível excluir o projeto.",
  duplicateFailed: "Não foi possível duplicar o projeto.",
  notFound: "Projeto não encontrado.",
};

export const apiProjectsMessages = defineMessages(ptBR, {
  "en-US": {
    notAuthenticated: "Not signed in.",
    invalidProject: "Invalid project.",
    invalidProjectData: "Invalid project data.",
    loadFailed: "Could not load the projects.",
    createFailed: "Could not create the project.",
    updateFailed: "Could not update the project.",
    deleteFailed: "Could not delete the project.",
    duplicateFailed: "Could not duplicate the project.",
    notFound: "Project not found.",
  },
  "es-ES": {
    notAuthenticated: "No has iniciado sesión.",
    invalidProject: "Proyecto no válido.",
    invalidProjectData: "Los datos del proyecto no son válidos.",
    loadFailed: "No se pudieron cargar los proyectos.",
    createFailed: "No se pudo crear el proyecto.",
    updateFailed: "No se pudo actualizar el proyecto.",
    deleteFailed: "No se pudo eliminar el proyecto.",
    duplicateFailed: "No se pudo duplicar el proyecto.",
    notFound: "Proyecto no encontrado.",
  },
});
