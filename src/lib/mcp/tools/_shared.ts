import type { CallToolResult, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";

/** Somente leitura: a ferramenta não escreve nada no banco nem na Runware. */
export const READ_ONLY: ToolAnnotations = { readOnlyHint: true };

/** Escrita não destrutiva: cria ou altera, nunca apaga. */
export const WRITE: ToolAnnotations = { readOnlyHint: false, destructiveHint: false };

/** Resposta de sucesso: o objeto vai serializado como texto JSON. */
export function okResult(value: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}

/** Erro de negócio: mensagem em português, sem detalhes internos. */
export function errorResult(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}
