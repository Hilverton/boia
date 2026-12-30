// Estado de assinatura para a interface (funções puras, sem React nem I/O).
// Os tipos espelham GET /api/billing/status, POST /api/billing/checkout e POST /api/billing/portal,
// e os códigos 402 de src/lib/billing/gate.ts.

export type BillingPlan = "essencial" | "completo";

export type BillingStatus = {
  enforced: boolean;
  plan: BillingPlan | null;
  late: boolean;
  /** Plano à venda agora no Stripe Checkout. O link não vem aqui: só se o plano pode ser comprado. */
  checkout: { essencial: boolean; completo: boolean };
  /** Há assinatura no Stripe: troca de plano e cancelamento são feitos no portal. */
  manage: boolean;
};

export const BILLING_DENIAL_CODES = ["subscription_required", "plan_required", "plan_limit"] as const;
export type BillingDenialCode = (typeof BILLING_DENIAL_CODES)[number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** URL normalizada se for https; null para qualquer outra coisa (http, javascript:, data:, lixo). */
function httpsUrlOrNull(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Valida a resposta inteira de GET /api/billing/status. Qualquer campo fora do formato
 * rejeita a resposta (null): nada de aceitar parcialmente um estado malformado.
 */
export function parseBillingStatus(value: unknown): BillingStatus | null {
  if (!isRecord(value)) return null;
  const { enforced, plan, late, checkout, manage } = value;

  if (typeof enforced !== "boolean" || typeof late !== "boolean" || typeof manage !== "boolean") return null;
  if (!(plan === null || plan === "essencial" || plan === "completo")) return null;
  if (!isRecord(checkout)) return null;
  if (typeof checkout.essencial !== "boolean" || typeof checkout.completo !== "boolean") return null;

  return {
    enforced,
    plan,
    late,
    checkout: { essencial: checkout.essencial, completo: checkout.completo },
    manage,
  };
}

/**
 * URL de uma resposta 200 de POST /api/billing/checkout ou /api/billing/portal: `{url}` com https.
 * Qualquer outra forma, ou um link que não seja https, devolve null (a resposta inteira é recusada).
 */
export function parseBillingUrl(value: unknown): string | null {
  if (!isRecord(value) || typeof value.url !== "string") return null;
  return httpsUrlOrNull(value.url);
}

/** Código de bloqueio por plano de uma resposta 402, ou null para outros erros (ex.: billing_unavailable). */
export function billingDenialCode(data: unknown): BillingDenialCode | null {
  if (!isRecord(data)) return null;
  const code = data.code;
  return (BILLING_DENIAL_CODES as readonly unknown[]).includes(code)
    ? (code as BillingDenialCode)
    : null;
}

/** Texto do erro vindo do servidor (data.error), ou o texto de reserva quando não há. */
export function billingErrorText(data: unknown, fallback: string): string {
  if (isRecord(data) && typeof data.error === "string" && data.error.trim() !== "") {
    return data.error;
  }
  return fallback;
}

/** A entrada "Assinatura" aparece com cobrança ligada, um plano à venda ou assinatura para gerenciar. */
export function showSubscriptionEntry(status: BillingStatus | null): boolean {
  if (status === null) return false;
  return status.enforced || status.manage || status.checkout.essencial || status.checkout.completo;
}

/**
 * Botão "Assinar" de um plano: só sem assinatura para gerenciar, em plano à venda que não é o atual.
 * Com assinatura no Stripe, a troca passa pelo portal.
 */
export function canSubscribe(status: BillingStatus, plan: BillingPlan): boolean {
  // "completo" sem assinatura no Stripe também não oferece o plano inferior: seria cobrar por menos.
  return !status.manage && status.checkout[plan] && status.plan !== plan && status.plan !== "completo";
}
