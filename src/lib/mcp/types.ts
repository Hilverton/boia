/** Contexto de uma requisição MCP autenticada. `userId` vem do token validado, nunca do cliente. */
export interface McpContext {
  userId: string;
}
