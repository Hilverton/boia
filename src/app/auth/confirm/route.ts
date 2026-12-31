import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

import {
  CONFIRM_FAILED_NOTICE,
  CONFIRM_REVIEW_PATH,
  HOME_PATH,
  LOGIN_PATH,
  parseConfirmParams,
} from "@/lib/auth-confirm";
import { isSameOrigin } from "@/lib/auth-routes-origin";
import { logError } from "@/lib/safe-log";
import { createClient } from "@/lib/supabase/server";

// Destino fixo: nenhum parâmetro da URL escolhe para onde vamos (sem open redirect).
// 303 nas respostas ao POST, para o navegador seguir com GET.
function to(request: NextRequest, pathname: string, query?: string) {
  const url = new URL(pathname, request.nextUrl.origin);
  if (query) url.search = query;
  return NextResponse.redirect(url, request.method === "POST" ? 303 : 307);
}

function failure(request: NextRequest) {
  return to(request, LOGIN_PATH, `?notice=${CONFIRM_FAILED_NOTICE}`);
}

function review(request: NextRequest, tokenHash: string, type: string) {
  return to(request, CONFIRM_REVIEW_PATH, `?${new URLSearchParams({ token_hash: tokenHash, type })}`);
}

// Só o código do erro: nunca o token nem o e-mail.
function failed(request: NextRequest, error: { code?: string; status?: number }) {
  logError("auth confirm: failed", error.code ?? error.status ?? "unknown");
  return failure(request);
}

/**
 * Link do e-mail de confirmação. `code` (PKCE) está preso ao navegador pelo cookie do
 * verificador e vira sessão aqui. `token_hash` não está: vai para a página de confirmação.
 */
export async function GET(request: NextRequest) {
  const input = parseConfirmParams(request.nextUrl.searchParams);

  if (input.kind === "invalid") return failure(request);
  if (input.kind === "otp") return review(request, input.tokenHash, input.type);

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(input.code);
  if (error) return failed(request, error);

  return to(request, HOME_PATH);
}

/** O clique na página de confirmação: único caminho em que um `token_hash` cria sessão. */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request.headers, { requireOrigin: true })) {
    return new NextResponse(null, { status: 403 });
  }

  const form = await request.formData().catch(() => null);
  const field = (name: string) => {
    const value = form?.get(name);
    return typeof value === "string" ? value : "";
  };
  // Só token_hash e type: um `code` no formulário não vale.
  const input = parseConfirmParams(
    new URLSearchParams({ token_hash: field("token_hash"), type: field("type") }),
  );
  if (input.kind !== "otp") return failure(request);

  const supabase = await createClient();
  const { data, error: sessionError } = await supabase.auth.getUser();
  // Sem saber se há alguém conectado, não arrisca trocar a sessão (nem gasta o token).
  if (
    sessionError &&
    (isAuthRetryableFetchError(sessionError) ||
      sessionError.status === 429 ||
      (sessionError.status ?? 0) >= 500)
  ) {
    return failed(request, sessionError);
  }
  // Sessão aberta só é substituída se a pessoa marcou o aviso referente a essa conta.
  if (data.user && field("replace") !== data.user.id) {
    return review(request, input.tokenHash, input.type);
  }

  const { error } = await supabase.auth.verifyOtp({
    token_hash: input.tokenHash,
    type: input.type,
  });
  if (error) return failed(request, error);

  return to(request, HOME_PATH);
}
