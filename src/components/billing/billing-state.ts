// Estado de assinatura para a interface (funções puras, sem React nem I/O).
// Os tipos espelham GET /api/billing/status e os códigos 402 de src/lib/billing/gate.ts.

export type BillingPlan = "essencial" | "completo";

/** Opções com link de compra: os dois planos e o "teste" (só fora de produção; concede essencial). */
export type BillingCheckoutOption = BillingPlan | "teste";

export type BillingStatus = {
  enforced: boolean;
  plan: BillingPlan | null;
  late: boolean;
  checkout: { essencial: string | null; completo: string | null; teste: string | null };
};

export const BILLING_DENIAL_CODES = ["subscription_required", "plan_required", "plan_limit"] as const;
export type BillingDenialCode = (typeof BILLING_DENIAL_CODES)[number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function isCheckoutLink(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && isHttpsUrl(value));
}

/**
 * Valida a resposta inteira de GET /api/billing/status. Qualquer campo fora do formato
 * rejeita a resposta (null): nada de aceitar parcialmente um estado malformado.
 * checkout.teste ausente conta como null; presente tem de ser null ou https, como os outros.
 */
export function parseBillingStatus(value: unknown): BillingStatus | null {
  if (!isRecord(value)) return null;
  const { enforced, plan, late, checkout } = value;

  if (typeof enforced !== "boolean" || typeof late !== "boolean") return null;
  if (!(plan === null || plan === "essencial" || plan === "completo")) return null;
  if (!isRecord(checkout)) return null;
  const teste = checkout.teste === undefined ? null : checkout.teste;
  if (!isCheckoutLink(checkout.essencial) || !isCheckoutLink(checkout.completo)) return null;
  if (!isCheckoutLink(teste)) return null;

  return {
    enforced,
    plan,
    late,
    checkout: { essencial: checkout.essencial, completo: checkout.completo, teste },
  };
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

/** A entrada "Assinatura" aparece quando a cobrança está ligada ou há algum link de compra (teste incluído). */
export function showSubscriptionEntry(status: BillingStatus | null): boolean {
  if (status === null) return false;
  return (
    status.enforced ||
    status.checkout.essencial !== null ||
    status.checkout.completo !== null ||
    status.checkout.teste !== null
  );
}
