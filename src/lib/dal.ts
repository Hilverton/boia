import "server-only";

import { cache } from "react";
import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";

import { apiBillingMessages } from "@/i18n/messages/api-billing";
import { getMessages } from "@/i18n/server";
import { getAccess } from "@/lib/billing/access";
import {
  decideGate,
  isEnforced,
  limitFor,
  type GateAction,
  type GateCode,
} from "@/lib/billing/gate";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/safe-log";

/** Secret source is returned so callers can persist validation metadata only for BYOK keys. */
export interface RunwareKey {
  key: string;
  source: "vault" | "dev-env";
}

export const verifySession = cache(
  async (): Promise<{ userId: string; email: string | undefined }> => {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      redirect("/app/login");
    }

    return { userId: user.id, email: user.email };
  }
);

/** Usuário completo do Auth (com confirmação de e-mail), ou null. Uma leitura por requisição. */
export const requireAuthUser = cache(async (): Promise<User | null> => {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return null;
  }

  return user;
});

export const requireUser = cache(
  async (): Promise<{ userId: string; email: string | undefined } | null> => {
    const user = await requireAuthUser();
    if (!user) return null;

    return { userId: user.id, email: user.email };
  }
);

const NO_STORE = { "Cache-Control": "no-store" };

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

type BillingMessages = (typeof apiBillingMessages)["pt-BR"];

function denialMessage(code: GateCode, action: GateAction, t: BillingMessages): string {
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
 * Bloqueio por plano para uma ação protegida. Devolve null se pode seguir, ou a resposta
 * pronta: 402 com {error, code} quando o plano não permite; 500 quando o acesso não pôde
 * ser lido (nega, nunca libera). Sem a flag BILLING_ENFORCEMENT=on não consulta nada.
 */
export async function requireAccess(action: GateAction): Promise<Response | null> {
  if (!isEnforced(process.env)) return null;

  const t = await getMessages(apiBillingMessages);
  const user = await requireAuthUser();
  if (!user) {
    return NextResponse.json({ error: t.notAuthenticated }, { status: 401, headers: NO_STORE });
  }

  let decision;
  try {
    const access = await getAccess(user);
    const limit = limitFor(action, access.plan);
    const count = limit === null ? undefined : await countOwned(action, user.id);
    decision = decideGate({ enforced: true, plan: access.plan, action, count });
  } catch (error) {
    logError("billing gate: check failed", error);
    return NextResponse.json(
      { error: t.unavailable, code: "billing_unavailable" },
      { status: 500, headers: NO_STORE },
    );
  }

  if (decision.allowed) return null;
  return NextResponse.json(
    { error: denialMessage(decision.code, action, t), code: decision.code },
    { status: 402, headers: NO_STORE },
  );
}

function devFallback(): RunwareKey | null {
  if (process.env.NODE_ENV !== "production") {
    const key = process.env.RUNWARE_API_KEY;
    if (key && key.trim() !== "") {
      return { key, source: "dev-env" };
    }
  }
  return null;
}

/** Reads the user's BYOK secret through the Vault RPC; `userId` always comes from getUser(). */
export async function getRunwareKey(userId: string): Promise<RunwareKey | null> {
  let data: string | null = null;
  let rpcError: string | null = null;

  try {
    const result = await createAdminClient().rpc("read_runware_key", {
      p_user_id: userId,
    });
    if (result.error) {
      rpcError = result.error.message;
    } else {
      data = result.data;
    }
  } catch (error) {
    logError("runware key: unexpected error", error);
    return null;
  }

  if (rpcError) {
    if (/not found/i.test(rpcError)) {
      return devFallback();
    }
    logError("runware key: rpc failed", rpcError);
    return null;
  }

  if (typeof data === "string" && data.trim() !== "") {
    return { key: data, source: "vault" };
  }

  return devFallback();
}
