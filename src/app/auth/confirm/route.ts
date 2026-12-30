import { NextResponse, type NextRequest } from "next/server";

import {
  CONFIRM_FAILED_NOTICE,
  HOME_PATH,
  LOGIN_PATH,
  parseConfirmParams,
} from "@/lib/auth-confirm";
import { logError } from "@/lib/safe-log";
import { createClient } from "@/lib/supabase/server";

// Destino fixo: nenhum parâmetro da URL escolhe para onde vamos (sem open redirect).
function to(request: NextRequest, pathname: string, query?: string) {
  const url = new URL(pathname, request.nextUrl.origin);
  if (query) url.search = query;
  return NextResponse.redirect(url);
}

/** Link do e-mail de confirmação: aceita `code` (PKCE) ou `token_hash` + `type` (verifyOtp). */
export async function GET(request: NextRequest) {
  const input = parseConfirmParams(request.nextUrl.searchParams);
  const failure = () => to(request, LOGIN_PATH, `?notice=${CONFIRM_FAILED_NOTICE}`);

  if (input.kind === "invalid") return failure();

  const supabase = await createClient();
  const { error } =
    input.kind === "code"
      ? await supabase.auth.exchangeCodeForSession(input.code)
      : await supabase.auth.verifyOtp({ token_hash: input.tokenHash, type: input.type });

  if (error) {
    // Só o código do erro: nunca o token nem o e-mail.
    logError("auth confirm: failed", error.code ?? error.status ?? "unknown");
    return failure();
  }

  return to(request, HOME_PATH);
}
