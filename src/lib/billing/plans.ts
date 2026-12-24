// Planos e acesso (funções puras, sem banco). Os ids dos planos vêm do painel
// da Kiwify por variável de ambiente; um id desconhecido nunca concede acesso.

export const PLAN_KEYS = ["essencial", "completo"] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];

export const SUBSCRIPTION_STATUSES = [
  "active",
  "late",
  "canceled",
  "refunded",
  "chargeback",
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/** Estados que cortam o acesso na hora e nunca são reativados pelo webhook. */
export const REVOKED_STATUSES: readonly SubscriptionStatus[] = ["refunded", "chargeback"];

/**
 * Plano de teste (R$ 5 na Kiwify). Não é um PlanKey: só existe como opção de checkout
 * e como segundo id da Kiwify que concede o acesso do essencial, e só fora de produção.
 */
export const TEST_PLAN = "teste";

export type PlanIds = Partial<Record<PlanKey | typeof TEST_PLAN, string>>;

/** O plano de teste vale em qualquer NODE_ENV que não seja "production" (ausente conta como fora). */
export function testPlanEnabled(env: Record<string, string | undefined>): boolean {
  return env.NODE_ENV !== "production";
}

/**
 * Lê KIWIFY_PLAN_ID_ESSENCIAL e KIWIFY_PLAN_ID_COMPLETO, e KIWIFY_PLAN_ID_TESTE fora de
 * produção. Vazio conta como ausente.
 */
export function planIdsFromEnv(env: Record<string, string | undefined>): PlanIds {
  const ids: PlanIds = {};
  const essencial = env.KIWIFY_PLAN_ID_ESSENCIAL?.trim();
  const completo = env.KIWIFY_PLAN_ID_COMPLETO?.trim();
  if (essencial) ids.essencial = essencial;
  if (completo) ids.completo = completo;
  if (testPlanEnabled(env)) {
    const teste = env.KIWIFY_PLAN_ID_TESTE?.trim();
    if (teste) ids[TEST_PLAN] = teste;
  }
  return ids;
}

/** Plano pelo id da Kiwify. Id ausente, vazio ou desconhecido devolve null. O id de teste vira essencial. */
export function resolvePlan(planId: string | null | undefined, ids: PlanIds): PlanKey | null {
  if (!planId) return null;
  for (const key of PLAN_KEYS) {
    const configured = ids[key];
    if (configured && configured === planId) return key;
  }
  const teste = ids[TEST_PLAN];
  if (teste && teste === planId) return "essencial";
  return null;
}

/** Milissegundos de uma data ISO, ou null quando ausente ou inválida. */
export function timeOf(value: string | null | undefined): number | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : time;
}

export type AccessRow = {
  plan: string | null;
  status: string;
  access_until: string | null;
};

export type CurrentAccess = {
  plan: PlanKey | null;
  late: boolean;
  accessUntil: string | null;
};

/**
 * Plano vigente a partir das linhas do usuário. Vale a linha com acesso ainda
 * não vencido (access_until > agora) e que não esteja refunded/chargeback.
 * Completo vence essencial. `late` indica pagamento atrasado no plano vigente.
 */
export function currentAccess(rows: readonly AccessRow[], now: Date): CurrentAccess {
  const nowMs = now.getTime();
  const valid = rows.filter((row) => {
    const until = timeOf(row.access_until);
    return (
      (row.plan === "essencial" || row.plan === "completo") &&
      !REVOKED_STATUSES.includes(row.status as SubscriptionStatus) &&
      until !== null &&
      until > nowMs
    );
  });

  const plan: PlanKey | null = valid.some((row) => row.plan === "completo")
    ? "completo"
    : valid.some((row) => row.plan === "essencial")
      ? "essencial"
      : null;
  if (plan === null) return { plan: null, late: false, accessUntil: null };

  const ofPlan = valid.filter((row) => row.plan === plan);
  const latest = ofPlan.reduce((best, row) =>
    (timeOf(row.access_until) ?? 0) > (timeOf(best.access_until) ?? 0) ? row : best,
  );
  return {
    plan,
    late: ofPlan.some((row) => row.status === "late"),
    accessUntil: latest.access_until,
  };
}

/** E-mail em minúsculas e sem espaços, ou null. */
export function normalizeEmail(value: string | null | undefined): string | null {
  const email = value?.trim().toLowerCase();
  return email ? email : null;
}

/**
 * O e-mail do usuário só pode casar compra sem user_id quando foi confirmado
 * de verdade: contas auto-confirmadas não têm confirmation_sent_at.
 */
export function isConfirmedEmail(user: {
  email?: string | null;
  email_confirmed_at?: string | null;
  confirmation_sent_at?: string | null;
}): boolean {
  return Boolean(
    normalizeEmail(user.email) && user.email_confirmed_at && user.confirmation_sent_at,
  );
}
