import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { getAccess } from "./access.ts";
import {
  checkAccess,
  toolDenial,
  type AccessCheck,
  type AccessReads,
  type AccessUser,
} from "./enforce.ts";
import type { GateAction } from "./gate.ts";

/**
 * Recursos do dono que contam para o teto do plano. Projeto arquivado não conta (N1): arquivar
 * libera vaga. Ocultos (excluídos) não contam. Elementos: todos os do dono.
 */
async function countOwned(action: GateAction, userId: string): Promise<number> {
  const admin = createAdminClient();
  if (action === "project_create") {
    const { count, error } = await admin
      .from("projects")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", userId)
      .eq("hidden", false)
      .eq("archived", false);
    if (error) throw error;
    if (count === null) throw new Error("gate: project count unavailable");
    return count;
  }
  if (action === "element_create") {
    const { count, error } = await admin
      .from("elements")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", userId);
    if (error) throw error;
    if (count === null) throw new Error("gate: element count unavailable");
    return count;
  }
  throw new Error(`gate: no count for ${action}`);
}

const liveReads: AccessReads = {
  access: (user) => getAccess(user),
  count: (action, userId) => countOwned(action, userId),
};

/** Bloqueio para o usuário que a sessão da web já leu. */
export function checkUserAccess(user: AccessUser, action: GateAction): Promise<AccessCheck> {
  return checkAccess({ env: process.env, user, action, reads: liveReads });
}

/**
 * Usuário do Auth pelo id, com os campos que o acesso lê (e-mail e confirmações). Null quando
 * o usuário não existe. Outra falha é lançada, e quem chama nega.
 */
export async function loadAuthUser(userId: string): Promise<AccessUser | null> {
  const { data, error } = await createAdminClient().auth.admin.getUserById(userId);
  if (error) {
    if (error.status === 404) return null;
    throw error;
  }
  return data.user;
}

/** Bloqueio para uma ferramenta MCP, pelo id do token validado. */
export function mcpDenial(userId: string, action: GateAction): Promise<string | null> {
  return toolDenial({ env: process.env, userId, action, loadUser: loadAuthUser, reads: liveReads });
}
