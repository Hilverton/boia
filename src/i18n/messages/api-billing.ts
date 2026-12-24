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
  invalidData: "Dados inválidos.",
  notConfigured: "Pagamentos indisponíveis no momento. Tente mais tarde.",
  alreadySubscribed: "Você já tem uma assinatura ativa. Use o gerenciamento para trocar de plano.",
  checkoutFailed: "Não foi possível iniciar o pagamento. Tente novamente.",
  noCustomer: "Você ainda não tem uma assinatura para gerenciar.",
  portalFailed: "Não foi possível abrir o gerenciamento da assinatura. Tente novamente.",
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
    invalidData: "Invalid data.",
    notConfigured: "Payments are unavailable right now. Try again later.",
    alreadySubscribed: "You already have an active subscription. Use manage to change plans.",
    checkoutFailed: "Couldn't start the payment. Try again.",
    noCustomer: "You don't have a subscription to manage yet.",
    portalFailed: "Couldn't open subscription management. Try again.",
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
    invalidData: "Datos no válidos.",
    notConfigured: "Los pagos no están disponibles en este momento. Inténtalo más tarde.",
    alreadySubscribed: "Ya tienes una suscripción activa. Usa la gestión para cambiar de plan.",
    checkoutFailed: "No se pudo iniciar el pago. Inténtalo de nuevo.",
    noCustomer: "Todavía no tienes una suscripción que gestionar.",
    portalFailed: "No se pudo abrir la gestión de la suscripción. Inténtalo de nuevo.",
  },
});
