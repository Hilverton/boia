// Regras de rota do proxy, sem dependências (testáveis com `node --test`).
// Rotas públicas e de convidado. /auth/* é público: /auth/confirm precisa abrir com ou sem sessão.

export const PUBLIC_PATHS = ["/login", "/signup", "/auth"] as const;
// Quem já entrou não vê estas telas.
export const GUEST_ONLY_PATHS = ["/login", "/signup"] as const;

function matches(pathname: string, path: string): boolean {
  return pathname === path || pathname.startsWith(`${path}/`);
}

/** Para onde o proxy manda a requisição de página, ou null para deixá-la passar. */
export function redirectFor(pathname: string, signedIn: boolean): "/login" | "/" | null {
  const isPublic = PUBLIC_PATHS.some((path) => matches(pathname, path));
  if (!signedIn && !isPublic) return "/login";
  if (signedIn && GUEST_ONLY_PATHS.some((path) => matches(pathname, path))) return "/";
  return null;
}
