import { defineMessages } from "../define.ts";

const ptBR = {
  notAuthenticated: "Não autenticado.",
  unavailable: "Não foi possível verificar seu plano. Tente novamente.",
  subscriptionRequired: "Assine um plano para usar este recurso.",
  planRequired: "Este recurso faz parte do plano Completo.",
  planLimitProjects: (limit: number) =>
    `Seu plano Essencial permite até ${limit} projetos. Assine o Completo para criar mais.`,
  planLimitElements: (limit: number) =>
    `Seu plano Essencial permite até ${limit} elementos. Assine o Completo para criar mais.`,
};

export const apiBillingMessages = defineMessages(ptBR, {
  "en-US": {
    notAuthenticated: "Not signed in.",
    unavailable: "Couldn't check your plan. Try again.",
    subscriptionRequired: "Subscribe to a plan to use this feature.",
    planRequired: "This feature is part of the Complete plan.",
    planLimitProjects: (limit: number) =>
      `The Essential plan allows up to ${limit} projects. Subscribe to Complete to create more.`,
    planLimitElements: (limit: number) =>
      `The Essential plan allows up to ${limit} elements. Subscribe to Complete to create more.`,
  },
  "es-ES": {
    notAuthenticated: "No has iniciado sesión.",
    unavailable: "No se pudo verificar tu plan. Inténtalo de nuevo.",
    subscriptionRequired: "Suscríbete a un plan para usar esta función.",
    planRequired: "Esta función forma parte del plan Completo.",
    planLimitProjects: (limit: number) =>
      `Tu plan Essencial permite hasta ${limit} proyectos. Suscríbete al plan Completo para crear más.`,
    planLimitElements: (limit: number) =>
      `Tu plan Essencial permite hasta ${limit} elementos. Suscríbete al plan Completo para crear más.`,
  },
});
