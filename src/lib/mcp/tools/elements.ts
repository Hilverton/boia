import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";

import {
  ELEMENT_COLUMNS,
  ELEMENT_KINDS,
  ELEMENT_STATUSES,
  IMAGE_COLUMNS,
  MAX_ELEMENT_IMAGES,
  defaultHandle,
  groupImagesByElement,
  isValidHandle,
  prepareImages,
  removeElementObjects,
  signElementPaths,
  toElementTag,
  uploadElementImages,
  type ElementImageRow,
  type ElementRow,
} from "../../elements.ts";
import { logError } from "../../safe-log.ts";
import type { McpContext } from "../types.ts";

import { errorResult, MCP_LINK_TTL_S, okResult, READ_ONLY, WRITE } from "./_shared.ts";
import { loadAssetImages } from "./element-assets.ts";

/** Ferramentas de elementos: `list_elements` e `create_element`. Lógica de `src/app/api/elements/route.ts`. */
export function registerElementTools(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "list_elements",
    {
      title: "Listar elementos",
      description:
        "Lista os elementos (personagens, locais, adereços) do usuário, com URLs assinadas das imagens. Até 200 itens.",
      annotations: READ_ONLY,
    },
    async () => {
      const { createAdminClient } = await import("../../supabase/admin.ts");
      try {
        const admin = createAdminClient();
        const { data, error } = await admin
          .from("elements")
          .select(ELEMENT_COLUMNS)
          .eq("owner_id", ctx.userId)
          .order("created_at", { ascending: false })
          .limit(200);
        if (error) throw error;

        const rows = (data ?? []) as ElementRow[];
        const ids = rows.map((row) => row.id);
        let imageRows: ElementImageRow[] = [];
        if (ids.length > 0) {
          const { data: images, error: imagesError } = await admin
            .from("element_images")
            .select(IMAGE_COLUMNS)
            .in("element_id", ids);
          if (imagesError) throw imagesError;
          imageRows = (images ?? []) as ElementImageRow[];
        }

        // Os elementos já foram filtrados por owner_id; os paths são assinados em lote.
        const urls = await signElementPaths(
          ctx.userId,
          imageRows.map((image) => image.storage_path),
          MCP_LINK_TTL_S,
        );
        const grouped = groupImagesByElement(imageRows);
        const elements = rows.map((row) => toElementTag(row, grouped.get(row.id) ?? [], urls));
        return okResult({ elements });
      } catch (error) {
        logError("mcp list_elements: load failed", error);
        return errorResult("Não foi possível carregar os elementos.");
      }
    },
  );

  server.registerTool(
    "create_element",
    {
      title: "Criar elemento",
      description:
        "Cria um elemento do usuário com até 8 imagens. assetIds: ids de gerações ou uploads de imagem do próprio usuário (preferido); o elemento guarda uma cópia. images: data URLs (image/png, jpeg ou webp). Cada imagem tem no máximo 5 MB; a capa é a primeira (assetIds vêm antes de images).",
      inputSchema: {
        name: z.string().trim().min(1).max(80),
        version: z.string().trim().min(1).max(10).optional().default("01"),
        handle: z.string().optional(),
        kind: z.enum(ELEMENT_KINDS),
        status: z.enum(ELEMENT_STATUSES).optional().default("Sem status"),
        description: z.string().max(1000).optional(),
        assetIds: z.array(z.uuid()).max(MAX_ELEMENT_IMAGES).optional().default([]),
        images: z.array(z.string()).max(MAX_ELEMENT_IMAGES).optional().default([]),
      },
      annotations: WRITE,
    },
    async ({ name, version, handle: rawHandle, kind, status, description, assetIds, images }) => {
      const handle = rawHandle ?? defaultHandle(name);
      if (!isValidHandle(handle)) return errorResult("Identificador inválido.");

      if (assetIds.length + images.length > MAX_ELEMENT_IMAGES) {
        return errorResult(`Use no máximo ${MAX_ELEMENT_IMAGES} imagens.`);
      }
      const fromData = prepareImages(images);
      if (!fromData) return errorResult("Imagem inválida.");

      // Todos os assets são conferidos antes de criar o elemento.
      let prepared = fromData;
      try {
        const fromAssets = await loadAssetImages(ctx.userId, assetIds);
        if (!fromAssets.ok) return errorResult(fromAssets.message);
        prepared = [...fromAssets.images, ...fromData];
      } catch (error) {
        logError("mcp create_element: asset read failed", error);
        return errorResult("Não foi possível ler as referências.");
      }

      const { createAdminClient } = await import("../../supabase/admin.ts");
      const admin = createAdminClient();
      const { data: created, error: insertError } = await admin
        .from("elements")
        .insert({
          owner_id: ctx.userId,
          name,
          version,
          handle,
          trigger_tag: `@${handle}`,
          kind,
          status,
          description: description ?? null,
        })
        .select(ELEMENT_COLUMNS)
        .single();

      if (insertError) {
        if (isUniqueViolation(insertError)) {
          return errorResult("Já existe um elemento com esse identificador.");
        }
        logError("mcp create_element: create failed", insertError);
        return errorResult("Não foi possível salvar o elemento.");
      }
      if (!created) return errorResult("Não foi possível salvar o elemento.");

      let imageRows: ElementImageRow[] = [];
      let uploadedPaths: string[] = [];
      try {
        if (prepared.length > 0) {
          uploadedPaths = await uploadElementImages(ctx.userId, created.id, prepared);
          const { data: inserted, error: imagesError } = await admin
            .from("element_images")
            .insert(
              uploadedPaths.map((path, index) => ({
                element_id: created.id,
                storage_path: path,
                thumb_path: null,
                is_cover: index === 0,
                sort_order: index,
              })),
            )
            .select(IMAGE_COLUMNS);
          if (imagesError) throw imagesError;
          imageRows = (inserted ?? []) as ElementImageRow[];
        }
      } catch (error) {
        // Rollback igual à rota: remove os objetos enviados e o elemento recém-criado.
        logError("mcp create_element: image save failed", error);
        await removeElementObjects(uploadedPaths, ctx.userId);
        const { error: deleteError } = await admin
          .from("elements")
          .delete()
          .eq("id", created.id)
          .eq("owner_id", ctx.userId);
        if (deleteError) logError("mcp create_element: rollback delete failed", deleteError);
        return errorResult("Não foi possível salvar o elemento.");
      }

      const urls = await signElementPaths(
        ctx.userId,
        imageRows.map((image) => image.storage_path),
        MCP_LINK_TTL_S,
      );
      const element = toElementTag(
        created as ElementRow,
        groupImagesByElement(imageRows).get(created.id) ?? [],
        urls,
      );
      return okResult({ element });
    },
  );
}

function isUniqueViolation(error: unknown): boolean {
  return !!error && typeof error === "object" && (error as { code?: unknown }).code === "23505";
}
