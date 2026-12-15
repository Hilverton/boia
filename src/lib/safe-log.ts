const REDACTED = "[redacted]";
const MAX_LENGTH = 200;

// Postgres unique/foreign-key errors quote the row values: `Key (email)=(a@b.com) already exists.`
// The value runs to the first `)` followed by whitespace, punctuation or the end of the text.
const PG_KEY_VALUE = /(Key \([^)]*\)=\()(.*?)(?=\)(?:\s|[.,;]|$)|$)/g;
const EMAIL = /\S+@\S+\.\S+/g;
const BEARER = /Bearer\s+\S+/gi;
const JWT = /eyJ[\w-]+\.[\w-]+\.[\w-]+/g;
// Long runs of token characters: API keys and UUIDs (36 chars with hyphens).
const LONG_SECRET = /[A-Za-z0-9_-]{24,}/g;

/** Replaces e-mails, bearer tokens, JWTs, long key-like runs and Postgres key values with `[redacted]`. */
export function sanitizeMessage(text: string): string {
  return text
    .replace(PG_KEY_VALUE, `$1${REDACTED}`)
    .replace(EMAIL, REDACTED)
    .replace(BEARER, REDACTED)
    .replace(JWT, REDACTED)
    .replace(LONG_SECRET, REDACTED);
}

function clean(text: string): string {
  return sanitizeMessage(text.replace(/\s*[\r\n]+\s*/g, " ")).slice(0, MAX_LENGTH);
}

function describeError(error: unknown): string {
  if (typeof error === "string") return clean(error);
  if (typeof error !== "object" || error === null) return "unknown";

  const { code, name, message } = error as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof code === "string" && code !== "") parts.push(clean(code));
  else if (typeof name === "string" && name !== "") parts.push(clean(name));
  if (typeof message === "string" && message !== "") parts.push(clean(message));
  return parts.length > 0 ? parts.join(" - ") : "unknown";
}

/**
 * Logs one line `<scope>: <code or name> - <sanitized message>`. The error object itself is never
 * printed, so request bodies, headers or other properties cannot reach the server log through it.
 */
export function logError(scope: string, error: unknown): void {
  console.error(`${scope}: ${describeError(error)}`);
}
