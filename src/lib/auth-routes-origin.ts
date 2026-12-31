// Checagem de mesma origem para mutações feitas por navegador (CSRF). Puro, sem I/O.

/**
 * true se o cabeçalho Origin, quando presente, aponta para o mesmo host do cabeçalho Host.
 * `requireOrigin`: recusa também quando Origin não vem (formulários de navegador sempre mandam).
 * "null", lista, caminho ou usuário no Origin são recusados.
 */
export function isSameOrigin(headers: Headers, { requireOrigin = false } = {}): boolean {
  const origin = headers.get("origin");
  if (origin === null) return !requireOrigin;
  const host = headers.get("host");
  if (!host) return false;
  try {
    const url = new URL(origin);
    if (url.origin !== origin) return false;
    // Atrás de um proxy que reescreve o Host, vale a origem pública configurada.
    const site = process.env.SITE_URL;
    if (site && URL.canParse(site) && new URL(site).origin === url.origin) return true;
    // Normaliza o Host com o mesmo esquema: caixa e porta padrão não fazem diferença.
    return url.host === new URL(`${url.protocol}//${host}`).host;
  } catch {
    return false;
  }
}
