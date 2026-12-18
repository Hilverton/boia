/** Único destino de retorno permitido após o login: a tela de consentimento OAuth. */
const CONSENT_PATH = "/oauth/consent";

function hasControlOrSpace(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * Devolve `value` somente se for um destino interno da tela de consentimento
 * (`/oauth/consent`, com query opcional). Qualquer outro valor devolve `null`,
 * para o login nunca redirecionar para fora do site (open redirect).
 */
export function safeNextPath(value: string | null | undefined): string | null {
  if (typeof value !== "string" || value === "") return null;
  // Espaços e caracteres de controle: navegadores os removem ou quebram o header Location.
  if (hasControlOrSpace(value)) return null;
  if (value.includes("//") || value.includes("\\")) return null;

  const queryStart = value.indexOf("?");
  const path = queryStart === -1 ? value : value.slice(0, queryStart);
  if (path.includes(":")) return null;
  // Igualdade exata: `/oauth/consentX` e `/oauth/consent/..` não passam.
  if (path !== CONSENT_PATH) return null;

  return value;
}
