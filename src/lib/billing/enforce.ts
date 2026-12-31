// Decisão de bloqueio por plano para um usuário, usada pela web (dal.ts) e pelo MCP.
// Puro: não lê banco nem cookie. Quem chama entrega o usuário e as leituras; o módulo
// server-only enforce-server.ts liga as leituras reais.

import type { User } from "@supabase/supabase-js";

import { apiBillingMessages } from "../../i18n/messages/api-billing.ts";
import { logError } from "../safe-log.ts";

import { decideGate, isEnforced, limitFor, type GateAction, type GateCode } from "./gate.ts";
import type { CurrentAccess } from "./plans.ts";

/** Campos do usuário que o acesso lê. O e-mail só casa compra sem user_id quando confirmado. */
export type AccessUser = Pick<User, "id" | "email" | "email_confirmed_at" | "confirmation_sent_at">;

/** Leituras que a decisão usa. `count` só é chamado quando a ação tem teto para o plano. */
export type AccessReads = {
  access(user: AccessUser): Promise<CurrentAccess>;
  count(action: GateAction, userId: string): Promise<number>;
};

export type AccessCheck =
  | { status: "allowed" }
  | { status: "denied"; code: GateCode }
  | { status: "unavailable" };

export type BillingMessages = (typeof apiBillingMessages)["pt-BR"];

/**
 * Decide se o usuário pode executar a ação. Com a flag desligada, libera sem nenhuma leitura.
 * Falha de leitura ou da decisão vira `unavailable`, que quem chama trata como negação.
 */
export async function checkAccess(input: {
  env: Record<string, string | undefined>;
  user: AccessUser;
  action: GateAction;
  reads: AccessReads;
}): Promise<AccessCheck> {
  if (!isEnforced(input.env)) return { status: "allowed" };
  try {
    const access = await input.reads.access(input.user);
    const limit = limitFor(input.action, access.plan);
    const count =
      limit === null ? undefined : await input.reads.count(input.action, input.user.id);
    const decision = decideGate({ enforced: true, plan: access.plan, action: input.action, count });
    if (decision.allowed) return { status: "allowed" };
    return { status: "denied", code: decision.code };
  } catch (error) {
    logError("billing gate: check failed", error);
    return { status: "unavailable" };
  }
}

/** Texto da recusa, de `apiBillingMessages`. O teto do Essencial vem de `limitFor`. */
export function denialMessage(code: GateCode, action: GateAction, t: BillingMessages): string {
  switch (code) {
    case "subscription_required":
      return t.subscriptionRequired;
    case "plan_required":
      return t.planRequired;
    case "plan_limit": {
      const limit = limitFor(action, "essencial") ?? 0;
      return action === "element_create" ? t.planLimitElements(limit) : t.planLimitProjects(limit);
    }
  }
}

/**
 * Bloqueio de uma ferramenta MCP, em pt-BR. Devolve a mensagem de recusa, ou null quando a ação
 * pode seguir. O usuário sai de `loadUser`, pelo id do token validado, nunca de parâmetro do
 * cliente. Com a flag desligada, não lê nada.
 */
export async function toolDenial(input: {
  env: Record<string, string | undefined>;
  userId: string;
  action: GateAction;
  loadUser: (userId: string) => Promise<AccessUser | null>;
  reads: AccessReads;
}): Promise<string | null> {
  if (!isEnforced(input.env)) return null;
  const t = apiBillingMessages["pt-BR"];

  let user: AccessUser | null;
  try {
    user = await input.loadUser(input.userId);
  } catch (error) {
    logError("billing gate: user lookup failed", error);
    return t.unavailable;
  }
  if (!user) return t.notAuthenticated;

  const check = await checkAccess({
    env: input.env,
    user,
    action: input.action,
    reads: input.reads,
  });
  if (check.status === "allowed") return null;
  if (check.status === "unavailable") return t.unavailable;
  return denialMessage(check.code, input.action, t);
}
