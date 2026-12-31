// Regras de rota do proxy, sem dependências externas (testáveis com `node --test`; só importa project-routes, também puro).
// Mapa: `/` é a landing (pública); a aplicação inteira fica sob `/app`, e o login e o cadastro
// ficam em `/app/login` e `/app/signup`. /auth/* é público: /auth/confirm precisa abrir com ou sem sessão.

import { projectIdFromPath, projectPath } from "./project-routes.ts";

// Rotas públicas além da landing. A landing não entra aqui: só a raiz exata é pública (ver redirectFor).
// /.well-known serve metadados OAuth (RFC 9728). /mcp é a página pública de conexão do assistente.
export const PUBLIC_PATHS = ["/app/login", "/app/signup", "/auth", "/.well-known", "/mcp"] as const;
// Quem já entrou não vê estas telas.
export const GUEST_ONLY_PATHS = ["/app/login", "/app/signup"] as const;

function matches(pathname: string, path: string): boolean {
  return pathname === path || pathname.startsWith(`${path}/`);
}

/** Para onde o proxy manda a requisição de página, ou null para deixá-la passar. */
export function redirectFor(
  pathname: string,
  signedIn: boolean,
): "/app/login" | "/app" | null {
  // `/` vale só como raiz exata: como prefixo deixaria abertas todas as rotas.
  const isPublic =
    pathname === "/" || PUBLIC_PATHS.some((path) => matches(pathname, path));
  if (!signedIn && !isPublic) return "/app/login";
  if (signedIn && GUEST_ONLY_PATHS.some((path) => matches(pathname, path))) return "/app";
  return null;
}

/**
 * Destino `next` de login e cadastro. Allowlist estrita: só um caminho de projeto válido
 * (`/app/projetos/<uuid>`) passa, e o caminho devolvido é reconstruído com `projectPath`, nunca
 * a string recebida. Qualquer outro valor (URL absoluta, `//host`, barra invertida, encoding,
 * query extra, outra rota, array, ausente) vira null.
 */
export function validNextPath(
  next: string | readonly string[] | null | undefined,
): string | null {
  if (typeof next !== "string") return null;
  const id = projectIdFromPath(next);
  return id ? projectPath(id) : null;
}

/** Para onde o login ou o cadastro manda depois de criar sessão: o `next` validado, ou `/app`. */
export function postLoginPath(
  next: string | readonly string[] | null | undefined,
): string {
  return validNextPath(next) ?? "/app";
}

/** Caminho de login ou cadastro com `next` preservado, quando há um destino válido. */
export function authPathWith(
  path: "/app/login" | "/app/signup",
  next: string | null,
): string {
  const valid = validNextPath(next);
  return valid ? `${path}?next=${encodeURIComponent(valid)}` : path;
}
