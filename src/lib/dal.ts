import "server-only";

import { cache } from "react";
import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";

import { apiBillingMessages } from "@/i18n/messages/api-billing";
import { getMessages } from "@/i18n/server";
import { denialMessage } from "@/lib/billing/enforce";
import { checkUserAccess } from "@/lib/billing/enforce-server";
import { isEnforced, type GateAction } from "@/lib/billing/gate";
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
 * Bloqueio por plano para uma ação protegida. Devolve null se pode seguir, ou a resposta
 * pronta: 402 com {error, code} quando o plano não permite; 500 quando o acesso não pôde
 * ser lido (nega, nunca libera). Sem a flag BILLING_ENFORCEMENT=on não consulta nada.
 * A decisão por usuário é a mesma do MCP (src/lib/billing/enforce.ts).
 */
export async function requireAccess(action: GateAction): Promise<Response | null> {
  if (!isEnforced(process.env)) return null;

  const t = await getMessages(apiBillingMessages);
  const user = await requireAuthUser();
  if (!user) {
    return NextResponse.json({ error: t.notAuthenticated }, { status: 401, headers: NO_STORE });
  }

  const check = await checkUserAccess(user, action);
  if (check.status === "unavailable") {
    return NextResponse.json(
      { error: t.unavailable, code: "billing_unavailable" },
      { status: 500, headers: NO_STORE },
    );
  }
  if (check.status === "allowed") return null;
  return NextResponse.json(
    { error: denialMessage(check.code, action, t), code: check.code },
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
