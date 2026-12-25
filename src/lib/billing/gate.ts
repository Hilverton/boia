// Decisão de bloqueio por plano (função pura, sem banco nem env). Quem chama lê o acesso,
// conta o que for preciso e passa aqui. Desligada a flag, tudo é permitido.

import type { PlanKey } from "./plans.ts";

export const GATE_ACTIONS = [
  "generate",
  "project_create",
  "element_create",
  "skill_read",
  "skill_write",
  "share",
] as const;
export type GateAction = (typeof GATE_ACTIONS)[number];

export const GATE_CODES = ["subscription_required", "plan_required", "plan_limit"] as const;
export type GateCode = (typeof GATE_CODES)[number];

export type GateDecision = { allowed: true } | { allowed: false; code: GateCode };

/** Qual plano a ação exige: qualquer plano ativo, ou o Completo. */
const REQUIRED_PLAN: Record<GateAction, "any" | "completo"> = {
  generate: "any",
  project_create: "any",
  element_create: "any",
  skill_read: "completo",
  skill_write: "completo",
  share: "completo",
};

/** Teto por plano para as ações que contam recursos do dono. Ausente = sem teto. */
const LIMITS: Partial<Record<GateAction, Partial<Record<PlanKey, number>>>> = {
  project_create: { essencial: 3 },
  element_create: { essencial: 15 },
};

/** Limite do plano para a ação, ou null se não há teto. Quem chama usa para decidir se conta. */
export function limitFor(action: GateAction, plan: PlanKey | null): number | null {
  if (plan === null) return null;
  return LIMITS[action]?.[plan] ?? null;
}

/** A flag liga o bloqueio só com o valor exato "on". */
export function isEnforced(env: Record<string, string | undefined>): boolean {
  return env.BILLING_ENFORCEMENT === "on";
}

/**
 * Decide se a ação passa. `count` é o número atual de recursos do dono (projetos
 * não ocultos, ou elementos); só é exigido quando a ação tem teto para o plano.
 * Sem plano ativo: subscription_required. Essencial em ação do Completo: plan_required.
 * Contagem igual ou acima do teto: plan_limit (a próxima criação passaria do teto).
 */
export function decideGate(input: {
  enforced: boolean;
  plan: PlanKey | null;
  action: GateAction;
  count?: number;
}): GateDecision {
  if (!input.enforced) return { allowed: true };

  if (input.plan === null) return { allowed: false, code: "subscription_required" };

  if (REQUIRED_PLAN[input.action] === "completo" && input.plan !== "completo") {
    return { allowed: false, code: "plan_required" };
  }

  const limit = limitFor(input.action, input.plan);
  if (limit !== null) {
    if (input.count === undefined) {
      // Programa errado: a ação tem teto e ninguém contou. Não libera.
      throw new Error(`gate: count is required for ${input.action}`);
    }
    if (input.count >= limit) return { allowed: false, code: "plan_limit" };
  }

  return { allowed: true };
}
