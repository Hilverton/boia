/** Contexto de uma requisição MCP autenticada. `userId` vem do token validado, nunca do cliente. */
export interface McpContext {
  userId: string;
  /** Origem da requisição (`https://host`), usada quando `NEXT_PUBLIC_SITE_URL` não existe. */
  origin?: string;
}
