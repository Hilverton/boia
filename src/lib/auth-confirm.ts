// Lógica pura do fluxo de confirmação de e-mail (sem I/O, sem "@/" para o `node --test` rodar direto).
//
// - parseConfirmParams: decide o que o GET /auth/confirm vai verificar. Só aceita token_hash+type
//   (verifyOtp) ou code (exchangeCodeForSession); tudo fora de um formato fechado vira "invalid".
// - buildEmailRedirectTo: monta o emailRedirectTo do signUp. A origem vem de SITE_URL (https; http
//   só para localhost). Fora de produção, sem SITE_URL, usa o Host da requisição só se for
//   localhost/127.0.0.1. Nunca usa X-Forwarded-*: são controlados pelo cliente (F3). Sem origem
//   confiável, devolve undefined e o Supabase usa a Site URL do painel.
// - token_hash não está preso ao navegador que pediu o e-mail: o GET só leva à página de
//   confirmação, e quem chama verifyOtp é um POST de mesma origem (ver app/auth/confirm).
// - Destino de falha: sempre /app/login com um código fixo (`?notice=confirm-failed`); a tela traduz.
// - Destino de sucesso: a home da aplicação, /app.

export const CONFIRM_PATH = "/auth/confirm";
/** Página que pede o clique antes de um `token_hash` virar sessão. */
export const CONFIRM_REVIEW_PATH = "/auth/confirm/review";
export const LOGIN_PATH = "/app/login";
export const HOME_PATH = "/app";
export const CONFIRM_FAILED_NOTICE = "confirm-failed";

/** Tipos de OTP de e-mail que esta rota aceita. `recovery` e `magiclink` têm telas próprias (não existem aqui). */
export const CONFIRM_OTP_TYPES = ["signup", "email", "email_change"] as const;
export type ConfirmOtpType = (typeof CONFIRM_OTP_TYPES)[number];

export type ConfirmInput =
  | { kind: "code"; code: string }
  | { kind: "otp"; tokenHash: string; type: ConfirmOtpType }
  | { kind: "invalid" };

// Caracteres de token/código: base64url, hex e UUID. Qualquer outra coisa (espaço, aspas, barra) é rejeitada.
const TOKEN_PATTERN = /^[A-Za-z0-9._~-]{1,256}$/;

function isValidToken(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

function isConfirmOtpType(value: string): value is ConfirmOtpType {
  return (CONFIRM_OTP_TYPES as readonly string[]).includes(value);
}

export function parseConfirmParams(params: URLSearchParams): ConfirmInput {
  const code = params.get("code");
  if (code !== null) {
    return isValidToken(code) ? { kind: "code", code } : { kind: "invalid" };
  }

  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  if (
    tokenHash !== null &&
    type !== null &&
    isValidToken(tokenHash) &&
    isConfirmOtpType(type)
  ) {
    return { kind: "otp", tokenHash, type };
  }
  return { kind: "invalid" };
}

export type RedirectSource = {
  /** Valor de SITE_URL (env do servidor). Vazio ou ausente: não definido. */
  siteUrl: string | undefined;
  isProduction: boolean;
  /** Cabeçalho Host da requisição. Usado só fora de produção, e só para localhost. */
  host: string | null;
};

const LOCAL_HOSTNAMES: readonly string[] = ["localhost", "127.0.0.1"];

/**
 * Origem de SITE_URL (`https://host[:porta]`), ou null. Só https; http só para localhost.
 * Credenciais, caminho e busca são descartados: vale só a origem.
 */
export function siteOrigin(siteUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(siteUrl);
  } catch {
    return null;
  }
  if (url.username !== "" || url.password !== "") return null;
  if (url.protocol === "https:") return url.origin;
  if (url.protocol === "http:" && LOCAL_HOSTNAMES.includes(url.hostname)) return url.origin;
  return null;
}

/**
 * Origem para o emailRedirectTo, ou null. Se SITE_URL estiver definida, só ela vale
 * (inválida vira null, sem cair para o Host). Sem SITE_URL: fora de produção, o Host
 * só vale se for localhost ou 127.0.0.1; em produção, null.
 */
export function confirmOrigin(source: RedirectSource): string | null {
  const configured = source.siteUrl?.trim() ?? "";
  if (configured !== "") return siteOrigin(configured);
  if (source.isProduction || !source.host) return null;

  let url: URL;
  try {
    url = new URL(`http://${source.host}`);
  } catch {
    return null;
  }
  // Host com usuário, caminho, busca ou outro host (ex.: "localhost@evil.test") não serve.
  if (url.username !== "" || url.password !== "") return null;
  if (!LOCAL_HOSTNAMES.includes(url.hostname)) return null;
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") return null;
  return url.origin;
}

/** emailRedirectTo do signUp, ou undefined (o Supabase então usa a Site URL do painel). */
export function buildEmailRedirectTo(source: RedirectSource): string | undefined {
  const origin = confirmOrigin(source);
  return origin === null ? undefined : `${origin}${CONFIRM_PATH}`;
}

/** Aviso que a tela de login mostra. Qualquer outro valor é ignorado. */
export function loginNotice(value: unknown): typeof CONFIRM_FAILED_NOTICE | null {
  return value === CONFIRM_FAILED_NOTICE ? CONFIRM_FAILED_NOTICE : null;
}
