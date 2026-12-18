import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";

import type { GenerationSource } from "../../generations.ts";
import { logError } from "../../safe-log.ts";
import type { McpContext } from "../types.ts";

import { errorResult, okResult, READ_ONLY, WRITE } from "./_shared.ts";
import { checkAssetScope, parsePage, uniqueIds } from "./pure.ts";

const MAX_ASSETS_PAGE = 50;
const MAX_UPDATE_IDS = 50;

// Colunas de `src/app/api/generations/[id]/route.ts` (GET), sem as de finalização.
const ASSET_COLUMNS =
  "id, prompt, model_key, air, aspect_ratio, quality, image_path, image_url, video_path, video_url, cost_usd, seed, dimensions, negative_prompt, is_favorite, type, project_id, status, created_at, params, downloaded_at, viewed_at, user_id";

/** Ferramentas de gerações: `list_assets`, `update_assets` e `get_generation`. */
export function registerAssetTools(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "list_assets",
    {
      title: "Listar gerações",
      description:
        'Lista as gerações da galeria do usuário, mais recentes primeiro, com URLs assinadas. Escopo único: "gallery" (padrão). Até 50 itens por chamada.',
      inputSchema: {
        scope: z.string().max(20).optional(),
        projectId: z.uuid().optional(),
        limit: z.number().int().min(1).max(MAX_ASSETS_PAGE).optional(),
        offset: z.number().int().min(0).optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ scope, projectId, limit, offset }) => {
      const scopeCheck = checkAssetScope(scope);
      if (!scopeCheck.ok) return errorResult(scopeCheck.message);
      const page = parsePage({ limit, offset }, MAX_ASSETS_PAGE);
      if (!page.ok) return errorResult(page.message);

      const { createAdminClient } = await import("../../supabase/admin.ts");
      const { signPaths, signReferencePaths, referencePathsFromParams, toGenerationItem } =
        await import("../../generations.ts");
      try {
        let query = createAdminClient()
          .from("generations")
          .select(ASSET_COLUMNS)
          .eq("user_id", ctx.userId)
          .eq("hidden", false);
        if (projectId) query = query.eq("project_id", projectId);

        const { data, error } = await query
          .order("created_at", { ascending: false })
          .range(page.offset, page.offset + page.limit - 1);
        if (error) throw error;

        const rows = (data ?? []) as GenerationSource[];
        const paths = rows
          .flatMap((row) => [row.image_path, row.video_path])
          .filter((path): path is string => !!path);
        const urls = await signPaths(ctx.userId, paths);
        const referenceUrls = await signReferencePaths(
          ctx.userId,
          rows.flatMap((row) => referencePathsFromParams(row.params)),
        );
        const assets = rows.map((row) => toGenerationItem(row, urls, referenceUrls));
        return okResult({ assets, limit: page.limit, offset: page.offset });
      } catch (error) {
        logError("mcp list_assets: load failed", error);
        return errorResult("Não foi possível carregar as gerações.");
      }
    },
  );

  server.registerTool(
    "update_assets",
    {
      title: "Favoritar gerações",
      description:
        "Marca ou desmarca como favoritas gerações do próprio usuário. Só altera isFavorite; não move itens entre projetos.",
      inputSchema: {
        ids: z.array(z.uuid()).min(1).max(MAX_UPDATE_IDS),
        isFavorite: z.boolean(),
      },
      annotations: WRITE,
    },
    async ({ ids, isFavorite }) => {
      const wanted = uniqueIds(ids);
      const { createAdminClient } = await import("../../supabase/admin.ts");
      const { data, error } = await createAdminClient()
        .from("generations")
        .update({ is_favorite: isFavorite })
        .in("id", wanted)
        .eq("user_id", ctx.userId)
        .select("id");

      if (error) {
        logError("mcp update_assets: update failed", error);
        return errorResult("Não foi possível atualizar as gerações.");
      }
      const updated = (data ?? []).map((row) => row.id);
      if (updated.length === 0) return errorResult("Geração não encontrada.");

      const updatedSet = new Set(updated);
      const notFound = wanted.filter((id) => !updatedSet.has(id));
      return okResult({ updated, notFound, isFavorite });
    },
  );

  server.registerTool(
    "get_generation",
    {
      title: "Ver geração",
      description:
        "Mostra uma geração do usuário: status, custo, URLs assinadas dos assets e erro, se houver. Não aguarda nem finaliza geração em andamento.",
      inputSchema: {
        id: z.uuid(),
      },
      annotations: READ_ONLY,
    },
    async ({ id }) => {
      const { createAdminClient } = await import("../../supabase/admin.ts");
      const { signPaths, signReferencePaths, referencePathsFromParams, toGenerationItem } =
        await import("../../generations.ts");
      try {
        const { data, error } = await createAdminClient()
          .from("generations")
          .select(ASSET_COLUMNS)
          .eq("id", id)
          .eq("user_id", ctx.userId)
          .maybeSingle();
        if (error) throw error;
        if (!data) return errorResult("Geração não encontrada.");

        const row = data as GenerationSource;
        const mediaPaths = [row.image_path, row.video_path].filter(
          (path): path is string => !!path,
        );
        const urls = await signPaths(ctx.userId, mediaPaths);
        const referenceUrls = await signReferencePaths(
          ctx.userId,
          referencePathsFromParams(row.params),
        );
        return okResult({ generation: toGenerationItem(row, urls, referenceUrls) });
      } catch (error) {
        logError("mcp get_generation: load failed", error);
        return errorResult("Não foi possível carregar a geração.");
      }
    },
  );
}
