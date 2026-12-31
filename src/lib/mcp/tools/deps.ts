import type { GateAction } from "../../billing/gate.ts";
import type { createAdminClient } from "../../supabase/admin.ts";

/**
 * Dependências trocáveis das ferramentas que gravam ou gastam. Sem elas, valem o bloqueio real e o
 * banco real (import dinâmico: os módulos são `server-only` e não carregam fora do servidor).
 */

/** Bloqueio por plano de uma ação: a mensagem de recusa, ou null quando a ação pode seguir. */
export type ToolGate = (userId: string, action: GateAction) => Promise<string | null>;

export const defaultGate: ToolGate = async (userId, action) =>
  (await import("../../billing/enforce-server.ts")).mcpDenial(userId, action);

export function gateOf(deps: { gate?: ToolGate }): ToolGate {
  return deps.gate ?? defaultGate;
}

/** Só o que as ferramentas usam do cliente do banco. */
export type AdminClient = Pick<ReturnType<typeof createAdminClient>, "from">;
export type AdminFactory = () => AdminClient;

export async function adminOf(deps: { admin?: AdminFactory }): Promise<AdminClient> {
  return deps.admin ? deps.admin() : (await import("../../supabase/admin.ts")).createAdminClient();
}
