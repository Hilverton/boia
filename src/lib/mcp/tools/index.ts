import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import type { McpContext } from "../types.ts";

import { registerAssetTools } from "./assets.ts";
import { registerCatalogTools } from "./catalog.ts";
import { registerElementTools } from "./elements.ts";
import { registerEstimateTools } from "./estimate.ts";
import { registerProjectTools } from "./projects.ts";

/** Registra todas as ferramentas MCP do Palette Studio. Cada módulo de ferramentas entra aqui. */
export function registerAllTools(server: McpServer, ctx: McpContext): void {
  registerCatalogTools(server, ctx);
  registerProjectTools(server, ctx);
  registerElementTools(server, ctx);
  registerAssetTools(server, ctx);
  registerEstimateTools(server, ctx);
}
