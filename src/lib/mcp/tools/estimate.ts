import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";

import { estimateConfiguredPrice } from "../../runware/pricing.ts";
import { logError } from "../../safe-log.ts";
import type { McpContext } from "../types.ts";

import { errorResult, okResult, READ_ONLY } from "./_shared.ts";
import { elementTagsOf, missingTagsOf } from "./pure.ts";

/** `strictObject`: campo fora da lista (como o antigo `ratio`) é recusado, não descartado em silêncio. */
const paramsSchema = z.strictObject({
  resolution: z.string().max(40).optional(),
  aspectRatio: z.string().max(20).optional(),
  count: z.number().int().min(1).max(4).optional(),
  duration: z.number().positive().optional(),
  quality: z.string().max(20).optional(),
});

/** Handles de elementos do próprio usuário entre `handles`: a mesma consulta que a geração faz. */
async function ownedElementHandles(
  userId: string,
  handles: readonly string[],
): Promise<ReadonlySet<string>> {
  const { createAdminClient } = await import("../../supabase/admin.ts");
  const { data, error } = await createAdminClient()
    .from("elements")
    .select("handle")
    .eq("owner_id", userId)
    .in("handle", [...handles]);
  if (error) throw error;
  return new Set((data ?? []).map((row) => row.handle));
}

export type PromptTags = { ok: true; missingTags: string[] } | { ok: false; message: string };

/**
 * As `@tags` do prompt sem elemento correspondente do usuário. Sem tags, não há consulta. Falha ao
 * consultar vira mensagem em pt-BR, nunca uma lista vazia que diga "todas existem".
 */
export async function missingPromptTags(
  userId: string,
  prompt: string,
  owned: (handles: readonly string[]) => Promise<ReadonlySet<string>> = (handles) =>
    ownedElementHandles(userId, handles),
): Promise<PromptTags> {
  const tags = elementTagsOf(prompt);
  if (tags.length === 0) return { ok: true, missingTags: [] };
  try {
    return { ok: true, missingTags: missingTagsOf(tags, await owned(tags)) };
  } catch (error) {
    logError("mcp estimate: element lookup failed", error);
    return { ok: false, message: "Não foi possível consultar os elementos do prompt agora." };
  }
}

/**
 * Estimativa de custo com as taxas publicadas do modelo. Devolve a unidade e o valor em USD
 * que o código já calcula. Não há conversão para BRL nem cotação de câmbio no código.
 */
export function registerEstimateTools(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "estimate",
    {
      title: "Estimar custo",
      description:
        "Estima o custo em USD de uma geração com as taxas publicadas do modelo. params: aspectRatio, resolution, quality, count e duration; outros campos são recusados. Com prompt, devolve missingTags: as @tags do prompt sem elemento seu correspondente (sem anexos, @image1 e similares também entram). Só leitura: não gasta créditos. kind: exact, from (piso) ou unknown.",
      inputSchema: {
        model: z.string().min(1).max(128),
        params: paramsSchema.optional(),
        prompt: z.string().trim().min(1).max(50000).optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ model, params, prompt }) => {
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
          aspectRatio: params?.aspectRatio,
          count: params?.count,
          durationSeconds: params?.duration,
        });
        if (prompt === undefined) return okResult({ model, estimate });

        const tags = await missingPromptTags(ctx.userId, prompt);
        if (!tags.ok) return errorResult(tags.message);
        return okResult({ model, estimate, missingTags: tags.missingTags });
      } catch (error) {
        logError("mcp estimate: pricing unavailable", error);
        return errorResult("Não foi possível calcular a estimativa agora.");
      }
    },
  );
}
