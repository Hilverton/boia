import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";

import { estimateConfiguredPrice } from "../../runware/pricing.ts";
import { logError } from "../../safe-log.ts";
import type { McpContext } from "../types.ts";

import { errorResult, okResult, READ_ONLY } from "./_shared.ts";

/**
 * Estimativa de custo com as taxas publicadas do modelo. Devolve a unidade e o valor em USD
 * que o código já calcula. Não há conversão para BRL nem cotação de câmbio no código.
 */
export function registerEstimateTools(server: McpServer, _ctx: McpContext): void {
  server.registerTool(
    "estimate",
    {
      title: "Estimar custo",
      description:
        "Estima o custo em USD de uma geração com as taxas publicadas do modelo. kind: exact, from (piso) ou unknown.",
      inputSchema: {
        model: z.string().min(1).max(128),
        params: z
          .object({
            resolution: z.string().max(40).optional(),
            ratio: z.string().max(20).optional(),
            count: z.number().int().min(1).max(4).optional(),
            duration: z.number().positive().optional(),
            quality: z.string().max(20).optional(),
          })
          .optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ model, params }) => {
      const { isKnownModel, getModelSchema } = await import("../../runware/catalog.ts");
      try {
        if (!(await isKnownModel(model))) {
          return errorResult("Modelo não encontrado no catálogo Runware.");
        }
        const schema = await getModelSchema(model);
        const estimate = estimateConfiguredPrice(schema.pricing, {
          modelId: model,
          quality: params?.quality,
          resolution: params?.resolution,
          aspectRatio: params?.ratio,
          count: params?.count,
          durationSeconds: params?.duration,
        });
        return okResult({ model, estimate });
      } catch (error) {
        logError("mcp estimate: pricing unavailable", error);
        return errorResult("Não foi possível calcular a estimativa agora.");
      }
    },
  );
}
