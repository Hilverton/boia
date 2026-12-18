"use server";

import { redirect } from "next/navigation";

import { verifySession } from "@/lib/dal";
import { logError } from "@/lib/safe-log";
import { createClient } from "@/lib/supabase/server";

const CONSENT_PATH = "/oauth/consent";
// O id entra em URL do Supabase sem escape: só aceitamos caracteres seguros.
const AUTHORIZATION_ID = /^[A-Za-z0-9_-]{1,128}$/;

function readAuthorizationId(formData: FormData): string | null {
  const value = formData.get("authorization_id");
  return typeof value === "string" && AUTHORIZATION_ID.test(value) ? value : null;
}

async function decide(formData: FormData, action: "approve" | "deny"): Promise<void> {
  await verifySession();

  const authorizationId = readAuthorizationId(formData);
  if (!authorizationId) redirect(CONSENT_PATH);

  const supabase = await createClient();
  const result =
    action === "approve"
      ? await supabase.auth.oauth.approveAuthorization(authorizationId)
      : await supabase.auth.oauth.denyAuthorization(authorizationId);

  if (result.error) {
    logError(`oauth consent: ${action} failed`, result.error);
    redirect(
      `${CONSENT_PATH}?authorization_id=${encodeURIComponent(authorizationId)}&erro=1`,
    );
  }

  // URL de retorno ao cliente OAuth, devolvida pelo próprio Supabase.
  redirect(result.data.redirect_url);
}

export async function approveAuthorizationAction(formData: FormData): Promise<void> {
  await decide(formData, "approve");
}

export async function denyAuthorizationAction(formData: FormData): Promise<void> {
  await decide(formData, "deny");
}
