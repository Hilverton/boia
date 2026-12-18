import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";

import { estimatePrice } from "../../runware/pricing.ts";
import type { ModelPricing } from "../../../types/index.ts";
import { logError } from "../../safe-log.ts";
import type { McpContext } from "../types.ts";

import { errorResult, okResult, READ_ONLY } from "./_shared.ts";
import {
  mapInBatches,
  mergeResolutions,
  MODEL_STATUSES,
  parsePage,
  selectModels,
} from "./pure.ts";

const MAX_MODELS_PAGE = 100;
/** Buscas de schema simultâneas no máximo por lote (cache frio de até 100 modelos). */
const SCHEMA_BATCH_SIZE = 10;

function priceFrom(pricing: ModelPricing | null): { usd: number; unit: string } | undefined {
  const estimate = estimatePrice(pricing);
  return estimate.kind === "from" ? { usd: estimate.usd, unit: estimate.unit } : undefined;
}

/** Ferramentas de catálogo e conta: `list_models` e `get_balance`. */
export function registerCatalogTools(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "list_models",
    {
      title: "Listar modelos",
      description:
        "Lista modelos de imagem e vídeo do catálogo Runware, com paginação (limit até 100, padrão 50). Por padrão só modelos live. Filtros opcionais: status (live, deprecated, coming-soon ou all), type (image ou video) e query (texto no nome ou id).",
      inputSchema: {
        status: z.enum(MODEL_STATUSES).optional(),
        type: z.enum(["image", "video"]).optional(),
        query: z.string().max(100).optional(),
        limit: z.number().int().min(1).max(MAX_MODELS_PAGE).optional(),
        offset: z.number().int().min(0).optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ status, type, query, limit, offset }) => {
      const page = parsePage({ limit, offset }, MAX_MODELS_PAGE);
      if (!page.ok) return errorResult(page.message);

      const { getCatalog, getModelSchema } = await import("../../runware/catalog.ts");
      let catalog;
      try {
        catalog = await getCatalog();
      } catch (error) {
        logError("mcp list_models: catalog unavailable", error);
        return errorResult("Catálogo da Runware indisponível no momento.");
      }

      // Status filtra antes da conversão; total e paginação contam só o que sobra.
      const selected = selectModels(catalog, { status, type, query });
      const pageItems = selected.slice(page.offset, page.offset + page.limit);

      // Resolução e preço vêm do schema de cada modelo da página, em lotes de até 10.
      const details = await mapInBatches(pageItems, SCHEMA_BATCH_SIZE, async (model) => {
        try {
          const schema = await getModelSchema(model.id);
          return {
            resolutions: mergeResolutions(schema.request.resolutions, schema.video?.resolutions ?? []),
            price: priceFrom(schema.pricing),
          };
        } catch (error) {
          logError("mcp list_models: schema unavailable", error);
          return null;
        }
      });

      const items = pageItems.map((model, index) => {
        const detail = details[index];
        return {
          id: model.id,
          name: model.name,
          type: model.type,
          creator: model.creator,
          ...(detail ? { resolutions: detail.resolutions } : { schemaUnavailable: true }),
          ...(detail?.price ? { priceFrom: detail.price } : {}),
        };
      });

      return okResult({
        models: items,
        total: selected.length,
        limit: page.limit,
        offset: page.offset,
      });
    },
  );

  server.registerTool(
    "get_balance",
    {
      title: "Saldo Runware",
      description: "Consulta o saldo da conta Runware ligada à chave do usuário.",
      annotations: READ_ONLY,
    },
    async () => {
      const { getRunwareKey } = await import("../../dal.ts");
      const credential = await getRunwareKey(ctx.userId);
      if (!credential) return errorResult("Nenhuma chave Runware configurada.");

      const { runwareFetch, RunwareApiError } = await import("../../runware/client.ts");
      let data: unknown[];
      try {
        data = await runwareFetch(credential.key, [
          { taskType: "accountManagement", operation: "getDetails" },
        ]);
      } catch (error) {
        if (error instanceof RunwareApiError && error.status === 401) {
          return errorResult("Chave Runware inválida.");
        }
        logError("mcp get_balance: runware unavailable", error);
        return errorResult("Runware indisponível no momento.");
      }

      const first = data[0] as { balance?: unknown } | undefined;
      const balance = first?.balance;
      if (typeof balance !== "number" || !Number.isFinite(balance)) {
        logError("mcp get_balance: invalid balance in response", new Error("invalid balance"));
        return errorResult("Runware indisponível no momento.");
      }

      return okResult({ balance });
    },
  );
}
