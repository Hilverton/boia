import { defineMessages } from "../define.ts";

const ptBR = {
  all: "Todos",
  kindCharacter: "Personagens",
  kindLocation: "Locações",
  kindObject: "Objetos",
  statusNone: "Sem status",
  statusInProgress: "Em andamento",
  statusNeedsReview: "Precisa de revisão",
  statusApproved: "Aprovado",
  statusRejected: "Rejeitado",
};

export const elementFilterMessages = defineMessages(ptBR, {
  "en-US": {
    all: "All",
    kindCharacter: "Characters",
    kindLocation: "Locations",
    kindObject: "Objects",
    statusNone: "No status",
    statusInProgress: "In progress",
    statusNeedsReview: "Needs review",
    statusApproved: "Approved",
    statusRejected: "Rejected",
  },
  "es-ES": {
    all: "Todos",
    kindCharacter: "Personajes",
    kindLocation: "Localizaciones",
    kindObject: "Objetos",
    statusNone: "Sin estado",
    statusInProgress: "En curso",
    statusNeedsReview: "Necesita revisión",
    statusApproved: "Aprobado",
    statusRejected: "Rechazado",
  },
});
