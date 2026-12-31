import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { registerAllTools } from "./tools/index.ts";
import type { McpContext } from "./types.ts";

/** Cria o servidor MCP do Palette Studio para uma requisição autenticada. As ferramentas entram por `registerAllTools`. */
export function createMcpServer(ctx: McpContext): McpServer {
  const server = new McpServer({ name: "palette-studio", version: "0.1.0" });
  registerAllTools(server, ctx);
  return server;
}
