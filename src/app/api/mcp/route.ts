import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

import {
  batchNotSupported,
  buildWwwAuthenticate,
  isJsonRpcBatch,
  jsonRpcError,
  MAX_MCP_BODY_BYTES,
  methodNotAllowed,
  peekBody,
  resolveMcpUser,
} from "@/lib/mcp/auth";
import { createMcpServer } from "@/lib/mcp/server";
import type { McpContext } from "@/lib/mcp/types";
import { rateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/safe-log";

export const maxDuration = 120;

const RATE_LIMIT = 120;
const RATE_WINDOW_MS = 60_000;

export async function POST(request: Request): Promise<Response> {
  let ctx: McpContext | null;
  try {
    ctx = await resolveMcpUser(request);
  } catch (error) {
    logError("mcp auth: unavailable", error);
    return jsonRpcError(503, "Serviço de autenticação indisponível. Tente novamente.");
  }

  if (!ctx) {
    return jsonRpcError(401, "Não autenticado.", {
      "WWW-Authenticate": buildWwwAuthenticate(new URL(request.url).origin),
    });
  }

  const limit = rateLimit({
    key: `mcp:${ctx.userId}`,
    limit: RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
  });
  if (!limit.ok) {
    return jsonRpcError(429, "Muitas requisições. Aguarde e tente de novo.", {
      "Retry-After": String(limit.retryAfterS),
    });
  }

  try {
    // Lote (array) é recusado aqui. Corpo inválido ou acima do limite segue ao transporte, que responde.
    const text = await peekBody(request, MAX_MCP_BODY_BYTES);
    if (text !== null && isJsonRpcBatch(text)) return batchNotSupported();

    // Stateless: um servidor e um transporte novos por requisição, respostas em JSON.
    const server = createMcpServer({ ...ctx, origin: new URL(request.url).origin });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      maxRequestBodySize: MAX_MCP_BODY_BYTES,
    });
    await server.connect(transport);
    return await transport.handleRequest(request);
  } catch (error) {
    logError("mcp: request failed", error);
    return jsonRpcError(500, "Erro interno no servidor MCP.");
  }
}

// Sem sessão e sem stream SSE: GET e DELETE respondem 405 antes de auth, rate limit e transporte.
export async function GET(): Promise<Response> {
  return methodNotAllowed();
}

export async function DELETE(): Promise<Response> {
  return methodNotAllowed();
}
