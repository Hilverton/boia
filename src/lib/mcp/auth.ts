import { isAuthRetryableFetchError } from "@supabase/supabase-js";

import type { McpContext } from "./types.ts";

const BEARER_HEADER = /^bearer\s+(\S+)$/i;

/** Extrai o token de `Authorization: Bearer <token>`. Ausente, vazio ou de outro esquema devolve `null`. */
export function extractBearer(header: string | null): string | null {
  if (header === null) return null;
  const match = BEARER_HEADER.exec(header.trim());
  return match ? match[1] : null;
}

/** Valor do header `WWW-Authenticate` das respostas 401 (RFC 9728). */
export function buildWwwAuthenticate(origin: string): string {
  return `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`;
}

/** Resposta de erro da rota MCP, em JSON-RPC 2.0 (`id: null`, pois não há requisição a responder). */
export function jsonRpcError(status: number, message: string, headers: HeadersInit = {}): Response {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message }, id: null },
    { status, headers },
  );
}

/** Resposta 405 de GET e DELETE: o transporte stateless não tem sessão nem stream para oferecer. */
export function methodNotAllowed(): Response {
  return jsonRpcError(405, "Método não permitido.", { Allow: "POST" });
}

/** Limite do corpo de POST (4 MiB). É o default do transporte e é passado a ele explicitamente pela rota. */
export const MAX_MCP_BODY_BYTES = 4 * 1024 * 1024;

/** Resposta 400 para lote JSON-RPC (array): o transporte deste servidor aceita uma mensagem por requisição. */
export function batchNotSupported(): Response {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32600, message: "Lotes JSON-RPC não são suportados." }, id: null },
    { status: 400 },
  );
}

/**
 * Decide se o corpo é um lote (array JSON). Texto que não é JSON devolve `false`:
 * quem responde ao erro de parse é o transporte.
 */
export function isJsonRpcBatch(text: string): boolean {
  try {
    return Array.isArray(JSON.parse(text));
  } catch {
    return false;
  }
}

/**
 * Lê até `maxBytes` de uma cópia do corpo. O `request` original não é consumido e segue inteiro para o transporte.
 * Devolve `null` quando não há corpo, quando o `Content-Length` declarado já passa do limite ou quando o corpo
 * passa do limite. Nesses casos o transporte responde, com o próprio limite.
 */
export async function peekBody(request: Request, maxBytes: number): Promise<string | null> {
  if (request.body === null) return null;
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > maxBytes) return null;

  const copy = request.clone();
  if (copy.body === null) return null;
  const reader = copy.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) return null;
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    // Sem await: num tee, o cancel só resolve quando o ramo original também for cancelado (ele segue para o transporte).
    reader.cancel().catch(() => undefined);
  }
  return text + decoder.decode();
}

/**
 * Valida o access token OAuth do Supabase e devolve o dono dele.
 * Devolve `null` quando falta o token ou o Supabase o rejeita. Falha do serviço é lançada:
 * a rota responde 503, pois um token não verificado não é um token inválido.
 */
export async function resolveMcpUser(request: Request): Promise<McpContext | null> {
  const token = extractBearer(request.headers.get("authorization"));
  if (!token) return null;

  // Import sob demanda: admin.ts importa "server-only", que não carrega fora do servidor (testes unitários).
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { data, error } = await createAdminClient().auth.getUser(token);
  if (error) {
    if (isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500) throw error;
    return null;
  }
  if (!data.user) return null;
  return { userId: data.user.id };
}
