import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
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
import { adminOf, gateOf, type AdminFactory, type ToolGate } from "./deps.ts";
import { loadAssetImages } from "./element-assets.ts";
import { deleteElement, type ElementDeleteError } from "./element-delete.ts";
import { listElementPage } from "./element-list.ts";
import type { ElementStore } from "./element-store.ts";
import { editElement, type ElementEditError } from "./element-update.ts";
import { parsePage } from "./pure.ts";

/** Página máxima de `list_elements`, a mesma de `list_assets`. */
const MAX_ELEMENT_PAGE = 100;

/** Destrutiva: apaga o elemento e os arquivos das imagens, sem volta. */
const DESTRUCTIVE: ToolAnnotations = { readOnlyHint: false, destructiveHint: true };

/**
 * Dependências trocáveis nos testes. Sem elas, o banco e o Storage reais entram por import
 * dinâmico (o serviço é `server-only`, então não se importa estaticamente).
 */
export type ElementToolDeps = {
  store?: ElementStore;
  loadAssetImages?: typeof loadAssetImages;
  /** Bloqueio por plano de `create_element`; padrão: o da rota web de elementos. */
  gate?: ToolGate;
  /** Cliente do banco de `create_element`; padrão: o admin real. */
  admin?: AdminFactory;
};

/** Ferramentas de elementos: `list_elements`, `update_element`, `delete_element` e `create_element`. */
export function registerElementTools(
  server: McpServer,
  ctx: McpContext,
  deps: ElementToolDeps = {},
): void {
  const storeOf = async (): Promise<ElementStore> =>
    deps.store ?? (await import("../../services/elements.ts")).elementStore();
  const assetsOf = deps.loadAssetImages ?? loadAssetImages;

  server.registerTool(
    "list_elements",
    {
      title: "Listar elementos",
      description:
        "Lista os elementos (personagens, locais, adereços) do usuário, com URLs assinadas das imagens. Filtros opcionais: kind, status e query (até 80 caracteres; texto contido no nome ou no identificador, sem diferenciar maiúsculas; um @ inicial é ignorado). Paginação: limit (padrão 50, máximo 100) e offset. A resposta traz total após os filtros.",
      inputSchema: {
        kind: z.enum(ELEMENT_KINDS).optional(),
        status: z.enum(ELEMENT_STATUSES).optional(),
        query: z.string().trim().max(80).optional(),
        limit: z.number().int().min(1).max(MAX_ELEMENT_PAGE).optional(),
        offset: z.number().int().min(0).optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ kind, status, query, limit, offset }) => {
      const page = parsePage({ limit, offset }, MAX_ELEMENT_PAGE);
      if (!page.ok) return errorResult(page.message);
      try {
        const result = await listElementPage(
          { store: await storeOf(), ttlSeconds: MCP_LINK_TTL_S },
          ctx.userId,
          { kind, status, query },
          page,
        );
        return okResult(result);
      } catch (error) {
        logError("mcp list_elements: load failed", error);
        return errorResult("Não foi possível carregar os elementos.");
      }
    },
  );

  server.registerTool(
    "update_element",
    {
      title: "Editar elemento",
      description:
        "Edita um elemento do usuário; só os campos informados mudam. imageIds: quais imagens atuais ficam, na ordem (omitido mantém todas; [] remove todas; id que não é imagem deste elemento ou repetido é erro e nada muda). addAssetIds: gerações ou uploads de imagem do próprio usuário, adicionados depois das mantidas. No total são no máximo 8 imagens; a primeira da lista final é a capa. description: até 1000 caracteres, ou null para limpar. Trocar o identificador faz os prompts com o identificador antigo deixarem de encontrar o elemento.",
      inputSchema: z.strictObject({
        id: z.uuid(),
        name: z.string().trim().min(1).max(80).optional(),
        version: z.string().trim().min(1).max(10).optional(),
        handle: z.string().optional(),
        kind: z.enum(ELEMENT_KINDS).optional(),
        status: z.enum(ELEMENT_STATUSES).optional(),
        description: z.string().max(1000).nullable().optional(),
        imageIds: z.array(z.uuid()).max(MAX_ELEMENT_IMAGES).optional(),
        addAssetIds: z.array(z.uuid()).max(MAX_ELEMENT_IMAGES).optional(),
      }),
      annotations: WRITE,
    },
    async ({ id, name, version, handle, kind, status, description, imageIds, addAssetIds }) => {
      const changed = [name, version, handle, kind, status, description, imageIds, addAssetIds].some(
        (value) => value !== undefined,
      );
      if (!changed) return errorResult("Informe pelo menos um campo além de id.");

      try {
        const outcome = await editElement(
          { store: await storeOf(), loadAssetImages: assetsOf, ttlSeconds: MCP_LINK_TTL_S },
          ctx.userId,
          {
            id,
            name,
            version,
            handle,
            kind,
            status,
            description,
            keepImageIds: imageIds,
            strictImageIds: true,
            addAssetIds,
          },
        );
        if (!outcome.ok) return errorResult(updateMessage(outcome.error));
        if (!outcome.handleChanged) return okResult({ element: outcome.element });
        return okResult({
          element: outcome.element,
          warning: handleWarning(outcome.previousHandle, outcome.handle),
        });
      } catch (error) {
        logError("mcp update_element: failed", error);
        return errorResult("Não foi possível atualizar o elemento.");
      }
    },
  );

  server.registerTool(
    "delete_element",
    {
      title: "Excluir elemento",
      description:
        "Exclui um elemento do usuário e apaga os arquivos das suas imagens. Não há como desfazer. confirmHandle deve ser o identificador atual do elemento, com ou sem @; se não for igual, nada é excluído.",
      inputSchema: z.strictObject({
        id: z.uuid(),
        confirmHandle: z.string(),
      }),
      annotations: DESTRUCTIVE,
    },
    async ({ id, confirmHandle }) => {
      try {
        const outcome = await deleteElement(
          { store: await storeOf() },
          ctx.userId,
          id,
          confirmHandle,
        );
        if (!outcome.ok) return errorResult(deleteMessage(outcome.error));
        return okResult({ ok: true, id: outcome.id });
      } catch (error) {
        logError("mcp delete_element: failed", error);
        return errorResult("Não foi possível excluir o elemento.");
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
      // Mesmo bloqueio da rota web (POST /api/elements), antes de qualquer leitura ou gravação.
      const denied = await gateOf(deps)(ctx.userId, "element_create");
      if (denied) return errorResult(denied);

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
        const fromAssets = await assetsOf(ctx.userId, assetIds);
        if (!fromAssets.ok) return errorResult(fromAssets.message);
        prepared = [...fromAssets.images, ...fromData];
      } catch (error) {
        logError("mcp create_element: asset read failed", error);
        return errorResult("Não foi possível ler as referências.");
      }

      const admin = await adminOf(deps);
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

/**
 * Mensagens de `update_element`. As de elemento inexistente, limite, identificador e falha usam os
 * textos da rota web. Os de `image-ids` e a ausência de campos são novos e ainda não foram decididos.
 */
function updateMessage(error: ElementEditError): string {
  switch (error.code) {
    case "not-found":
      return "Elemento não encontrado.";
    case "image-ids":
      return "imageIds deve listar só imagens atuais deste elemento, sem repetir ids.";
    case "asset":
      return error.message;
    case "asset-read":
      return "Não foi possível ler as referências.";
    case "max-images":
      return `Use no máximo ${MAX_ELEMENT_IMAGES} imagens.`;
    case "invalid-image":
      return "Imagem inválida.";
    case "invalid-handle":
      return "Identificador inválido.";
    case "handle-taken":
      return "Já existe um elemento com esse identificador.";
    case "failed":
      return "Não foi possível atualizar o elemento.";
  }
}

/** Aviso de troca de identificador. O texto é novo e ainda não foi decidido. */
function handleWarning(previous: string, next: string): string {
  return `O identificador mudou de @${previous} para @${next}. Prompts com @${previous} deixam de encontrar este elemento.`;
}

/** Mensagens de `delete_element`. A de confirmação não confere é nova e ainda não foi decidida. */
function deleteMessage(error: ElementDeleteError): string {
  switch (error.code) {
    case "not-found":
      return "Elemento não encontrado.";
    case "confirm-mismatch":
      return "O identificador de confirmação não confere com o do elemento. Nada foi excluído.";
    case "failed":
      return "Não foi possível excluir o elemento.";
  }
}
