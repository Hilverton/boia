import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";

import type { Database } from "../../../types/database.types.ts";
import type { GenerationItem } from "../../../types/index.ts";
import type { GenerationSource } from "../../generations.ts";
import { logError } from "../../safe-log.ts";
import { listUploads } from "../../uploads.ts";
import type { McpContext } from "../types.ts";

import { errorResult, MCP_LINK_TTL_S, okResult, READ_ONLY, WRITE } from "./_shared.ts";
import { updateAssets, type AssetUpdateOutcome, type AssetUpdateStore } from "./asset-update.ts";
import {
  checkAssetScope,
  checkScopeProject,
  mergeNewestFirst,
  nextWaitDelay,
  parsePage,
  resolveAssetScope,
  toUploadAsset,
  type UploadAsset,
} from "./pure.ts";

const MAX_ASSETS_PAGE = 50;
const MAX_UPDATE_IDS = 50;

type GenerationUpdate = Database["public"]["Tables"]["generations"]["Update"];

/** Banco de `update_assets` com o cliente admin. A decisão fica em `asset-update.ts`. */
const adminAssetUpdateStore: AssetUpdateStore = {
  async findProject(projectId) {
    const { createAdminClient } = await import("../../supabase/admin.ts");
    const { data, error } = await createAdminClient()
      .from("projects")
      .select("owner_id, hidden")
      .eq("id", projectId)
      .maybeSingle();
    if (error) throw error;
    return data;
  },
  async updateGenerations({ ids, userId, patch, visibleOnly }) {
    const { createAdminClient } = await import("../../supabase/admin.ts");
    const values: GenerationUpdate = {};
    if (patch.isFavorite !== undefined) values.is_favorite = patch.isFavorite;
    if (patch.projectId !== undefined) values.project_id = patch.projectId;

    let query = createAdminClient()
      .from("generations")
      .update(values)
      .in("id", [...ids])
      .eq("user_id", userId);
    if (visibleOnly) query = query.eq("hidden", false);
    const { data, error } = await query.select("id");
    if (error) throw error;
    return (data ?? []).map((row) => row.id);
  },
};

// Colunas de `src/app/api/generations/[id]/route.ts` (GET), sem as de finalização.
const ASSET_COLUMNS =
  "id, prompt, model_key, air, aspect_ratio, quality, image_path, image_url, video_path, video_url, cost_usd, seed, dimensions, negative_prompt, is_favorite, type, project_id, status, created_at, params, downloaded_at, viewed_at, user_id";

type GalleryEntry = GenerationItem & { source: "gallery" };
type UploadEntry = UploadAsset & { source: "upload" };
type AssetEntry = GalleryEntry | UploadEntry;

/** Gerações da galeria do usuário no intervalo [from, to] (índices), mais recentes primeiro. */
async function loadGallery(
  userId: string,
  projectId: string | undefined,
  from: number,
  to: number,
): Promise<GenerationItem[]> {
  const { createAdminClient } = await import("../../supabase/admin.ts");
  const { signPaths, signReferencePaths, referencePathsFromParams, toGenerationItem } =
    await import("../../generations.ts");
  let query = createAdminClient()
    .from("generations")
    .select(ASSET_COLUMNS)
    .eq("user_id", userId)
    .eq("hidden", false);
  if (projectId) query = query.eq("project_id", projectId);

  const { data, error } = await query.order("created_at", { ascending: false }).range(from, to);
  if (error) throw error;

  const rows = (data ?? []) as GenerationSource[];
  const paths = rows
    .flatMap((row) => [row.image_path, row.video_path])
    .filter((path): path is string => !!path);
  const urls = await signPaths(userId, paths, MCP_LINK_TTL_S);
  const referenceUrls = await signReferencePaths(
    userId,
    rows.flatMap((row) => referencePathsFromParams(row.params)),
    MCP_LINK_TTL_S,
  );
  return rows.map((row) => toGenerationItem(row, urls, referenceUrls));
}

/** Uma consulta de `get_generation`: atualiza a geração pronta e lê o estado atual. Erro de banco lança. */
type GenerationRead = { kind: "missing" } | { kind: "found"; item: GenerationItem };

async function readGenerationOnce(userId: string, id: string): Promise<GenerationRead> {
  // Finalização (gerações prontas) é feita pelo serviço compartilhado com a rota de polling.
  // Falha de finalização não impede a leitura: o estado guardado segue valendo.
  try {
    const { refreshGeneration } = await import("../../services/generation-poll.ts");
    const refreshed = await refreshGeneration(userId, id, MCP_LINK_TTL_S);
    if (refreshed.status === 404) return { kind: "missing" };
    if (refreshed.status >= 400) {
      logError("mcp get_generation: refresh failed", new Error(`HTTP ${refreshed.status}`));
    }
  } catch (error) {
    logError("mcp get_generation: refresh unavailable", error);
  }

  const { createAdminClient } = await import("../../supabase/admin.ts");
  const { signPaths, signReferencePaths, referencePathsFromParams, toGenerationItem } =
    await import("../../generations.ts");
  const { data, error } = await createAdminClient()
    .from("generations")
    .select(ASSET_COLUMNS)
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { kind: "missing" };

  const row = data as GenerationSource;
  const mediaPaths = [row.image_path, row.video_path].filter((path): path is string => !!path);
  const urls = await signPaths(userId, mediaPaths, MCP_LINK_TTL_S);
  const referenceUrls = await signReferencePaths(
    userId,
    referencePathsFromParams(row.params),
    MCP_LINK_TTL_S,
  );
  return { kind: "found", item: toGenerationItem(row, urls, referenceUrls) };
}

/** Ferramentas de gerações e uploads: `list_assets`, `update_assets` e `get_generation`. */
export function registerAssetTools(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "list_assets",
    {
      title: "Listar gerações",
      description:
        'Lista os itens do usuário com URLs assinadas, válidas por 12 h, mais recentes primeiro. scope: "gallery" (padrão) lista as gerações; "uploads" lista os uploads de imagem, vídeo e áudio, cada um com assetId (a listagem traz no máximo os 200 uploads mais recentes); "all" lista os dois, cada item com source "gallery" ou "upload". Até 50 itens por chamada. projectId só vale com "gallery", pois uploads não pertencem a projetos.',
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
      const resolved = resolveAssetScope(scope);
      const projectCheck = checkScopeProject(resolved, projectId);
      if (!projectCheck.ok) return errorResult(projectCheck.message);
      const page = parsePage({ limit, offset }, MAX_ASSETS_PAGE);
      if (!page.ok) return errorResult(page.message);

      try {
        if (resolved === "gallery") {
          const assets = await loadGallery(
            ctx.userId,
            projectId,
            page.offset,
            page.offset + page.limit - 1,
          );
          return okResult({ assets, limit: page.limit, offset: page.offset });
        }

        const uploads = (await listUploads(ctx.userId, MCP_LINK_TTL_S)).map(toUploadAsset);
        if (resolved === "uploads") {
          const assets = uploads.slice(page.offset, page.offset + page.limit);
          return okResult({ assets, limit: page.limit, offset: page.offset });
        }

        // "all": cada fonte entrega offset+limit antes do corte, para a página sair certa.
        const gallery: GalleryEntry[] = (
          await loadGallery(ctx.userId, undefined, 0, page.offset + page.limit - 1)
        ).map((item) => ({ ...item, source: "gallery" as const }));
        const uploadEntries: UploadEntry[] = uploads.map((item) => ({
          ...item,
          source: "upload" as const,
        }));
        const merged = mergeNewestFirst<AssetEntry>(gallery, uploadEntries);
        const assets = merged.slice(page.offset, page.offset + page.limit);
        return okResult({ assets, limit: page.limit, offset: page.offset });
      } catch (error) {
        logError("mcp list_assets: load failed", error);
        return errorResult(
          resolved === "gallery"
            ? "Não foi possível carregar as gerações."
            : "Não foi possível carregar os itens.",
        );
      }
    },
  );

  server.registerTool(
    "update_assets",
    {
      title: "Favoritar ou mover gerações",
      description:
        "Marca ou desmarca como favoritas e/ou move para um projeto gerações do próprio usuário. Informe isFavorite, projectId ou ambos; com os dois, é uma única atualização. Mover exige um projeto do próprio usuário e não oculto: projeto que só é compartilhado com ele não serve. Gerações ocultas não são movidas. Ids que não atualizam voltam em notFound. Uploads não entram.",
      inputSchema: {
        ids: z.array(z.uuid()).min(1).max(MAX_UPDATE_IDS),
        isFavorite: z.boolean().optional(),
        projectId: z.uuid().optional(),
      },
      annotations: WRITE,
    },
    async ({ ids, isFavorite, projectId }) => {
      let outcome: AssetUpdateOutcome;
      try {
        outcome = await updateAssets(adminAssetUpdateStore, {
          userId: ctx.userId,
          ids,
          isFavorite,
          projectId,
        });
      } catch (error) {
        logError("mcp update_assets: update failed", error);
        return errorResult("Não foi possível atualizar as gerações.");
      }
      return outcome.ok ? okResult(outcome.result) : errorResult(outcome.message);
    },
  );

  server.registerTool(
    "get_generation",
    {
      title: "Ver geração",
      description:
        "Mostra uma geração do usuário: status, custo, URLs assinadas dos assets (válidas por 12 h) e erro, se houver. Finaliza a geração quando ela já está pronta no provedor. Com wait: true, espera enquanto a geração estiver em andamento, consultando a cada 4 s por até 50 s, e devolve o estado do fim da espera.",
      inputSchema: {
        id: z.uuid(),
        wait: z.boolean().optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ id, wait }) => {
      const started = Date.now();
      try {
        for (;;) {
          const read = await readGenerationOnce(ctx.userId, id);
          if (read.kind === "missing") return errorResult("Geração não encontrada.");

          const delay = nextWaitDelay(Date.now() - started);
          if (!wait || read.item.status !== "generating" || delay === null) {
            return okResult({ generation: read.item });
          }
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      } catch (error) {
        logError("mcp get_generation: load failed", error);
        return errorResult("Não foi possível carregar a geração.");
      }
    },
  );
}
