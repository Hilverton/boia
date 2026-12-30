import { defineMessages } from "../define.ts";

const ptBR = {
  notAuthenticated: "Não autenticado.",
  invalidData: "Dados inválidos.",
  invalidProject: "Projeto inválido.",
  invalidEmail: "E-mail inválido.",
  notFound: "Projeto não encontrado.",
  accountNotFound: "Não há nenhuma conta com esse e-mail.",
  alreadyOwner: "Você já é o dono do projeto.",
  alreadyMember: "Essa pessoa já participa do projeto.",
  inviteFailed: "Não foi possível convidar a pessoa.",
  removeFailed: "Não foi possível remover a pessoa.",
  loadMembersFailed: "Não foi possível carregar os participantes.",
  memberFallbackName: "Participante",
};

export const apiShareMessages = defineMessages(ptBR, {
  "en-US": {
    notAuthenticated: "Not signed in.",
    invalidData: "Invalid data.",
    invalidProject: "Invalid project.",
    invalidEmail: "Invalid email address.",
    notFound: "Project not found.",
    accountNotFound: "There is no account with that email address.",
    alreadyOwner: "You already own this project.",
    alreadyMember: "This person already takes part in the project.",
    inviteFailed: "Could not invite this person.",
    removeFailed: "Could not remove this person.",
    loadMembersFailed: "Could not load the participants.",
    memberFallbackName: "Participant",
  },
  "es-ES": {
    notAuthenticated: "No has iniciado sesión.",
    invalidData: "Datos no válidos.",
    invalidProject: "Proyecto no válido.",
    invalidEmail: "El correo no es válido.",
    notFound: "Proyecto no encontrado.",
    accountNotFound: "No hay ninguna cuenta con ese correo.",
    alreadyOwner: "Ya eres el propietario del proyecto.",
    alreadyMember: "Esta persona ya participa en el proyecto.",
    inviteFailed: "No se pudo invitar a esta persona.",
    removeFailed: "No se pudo quitar a esta persona.",
    loadMembersFailed: "No se pudieron cargar los participantes.",
    memberFallbackName: "Participante",
  },
});
