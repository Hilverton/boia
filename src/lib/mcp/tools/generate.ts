import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import * as z from "zod";

import type { getCatalog } from "../../runware/catalog.ts";
import { logError } from "../../safe-log.ts";
import type { McpContext } from "../types.ts";

import { errorResult, MCP_LINK_TTL_S, okResult } from "./_shared.ts";
import { gateOf, type ToolGate } from "./deps.ts";
import {
  ASPECT_RATIOS,
  buildImageBody,
  buildVideoBody,
  checkParams,
  IMAGE_QUALITIES,
  isGenerating,
  MAX_REFS,
  readGeneration,
  readGenerations,
  serviceErrorMessage,
  type GenerateInput,
  type GenerationLike,
  type ModelKind,
} from "./generate-pure.ts";
import { removeUploadedRefs, resolveRefs } from "./generate-refs.ts";

/** Intervalo entre consultas do `wait`. */
const POLL_INTERVAL_MS = 4_000;
/** Tempo máximo do `wait`; depois disso devolve o último estado conhecido. */
const WAIT_LIMIT_MS = 50_000;

const GENERATE_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: true,
};

const paramsSchema = z.strictObject({
  aspectRatio: z.enum(ASPECT_RATIOS).optional(),
  resolution: z.string().max(40).optional(),
  quality: z.enum(IMAGE_QUALITIES).optional(),
  count: z.number().int().min(1).max(4).optional(),
  duration: z.number().int().min(1).max(600).optional(),
  negativePrompt: z.string().trim().max(2000).optional(),
});

// strictObject: campos fora do contrato (conta Sjinn, pasta, draft, formato...) são recusados, não ignorados.
const generateInputSchema = z.strictObject({
  model: z.string().min(1).max(128),
  prompt: z.string().trim().min(1).max(50000),
  projectId: z.uuid(),
  params: paramsSchema.optional(),
  refs: z
    .array(
      z.strictObject({
        assetId: z.uuid(),
        role: z.enum(["reference", "first", "last"]),
      }),
    )
    .max(MAX_REFS)
    .optional(),
  ignoreMissingTags: z.boolean().optional(),
  wait: z.boolean().optional(),
});

type GenerateRequest = z.infer<typeof generateInputSchema>;

type Catalog = Awaited<ReturnType<typeof getCatalog>>;
type CreateGeneration = (userId: string, body: unknown) => Promise<Response>;

/** Dependências trocáveis nos testes; sem elas, valem o bloqueio, o catálogo e os serviços reais. */
export type GenerateToolDeps = {
  gate?: ToolGate;
  catalog?: () => Promise<Catalog>;
  loadCreate?: (kind: ModelKind) => Promise<CreateGeneration>;
};

/** Ferramenta `generate`: cria imagem ou vídeo gastando créditos da Runware do usuário. */
export function registerGenerateTools(
  server: McpServer,
  ctx: McpContext,
  deps: GenerateToolDeps = {},
): void {
  server.registerTool(
    "generate",
    {
      title: "Gerar imagem ou vídeo",
      description:
        "Gera uma imagem ou um vídeo com um modelo do catálogo Runware; o tipo vem do catálogo. GASTA CRÉDITOS da conta Runware do usuário: chame `estimate` antes para ver o custo. PROJETO: se o usuário não indicou o projeto, PERGUNTE antes de gerar se ele quer um projeto existente (mostre os de `list_projects`) ou um novo (`create_project`); não escolha por ele nem use o padrão sem confirmação. Uma escolha já feita na conversa vale para as próximas gerações. Limite de fila: no máximo 10 imagens e 4 vídeos em geração ao mesmo tempo por usuário; passando disso a chamada é recusada antes de gastar créditos. O resultado é acompanhado com `get_generation`; com wait: true, espera até 50 s e devolve o último estado. params: aspectRatio em qualquer tipo; quality e count só para imagem; resolution e duration só para vídeo. refs: até 8 assets do próprio usuário (geração ou upload), com role reference; first e last são quadros de vídeo.",
      inputSchema: generateInputSchema,
      annotations: GENERATE_ANNOTATIONS,
    },
    async (input) => generate(ctx.userId, input, deps),
  );
}

async function generate(userId: string, input: GenerateRequest, deps: GenerateToolDeps) {
  // Mesmo bloqueio da rota web (runware/generate e runware/video), antes de qualquer efeito.
  const denied = await gateOf(deps)(userId, "generate");
  if (denied) return errorResult(denied);

  const model = await modelKindOf(input.model, deps.catalog);
  if (!model.ok) return errorResult(model.message);
  const kind = model.kind;

  const params = input.params ?? {};
  const paramsCheck = checkParams(kind, params);
  if (!paramsCheck.ok) return errorResult(paramsCheck.message);

  // Carregado antes de qualquer reenvio de arquivo: uma falha aqui não deixa objetos para trás.
  const create = await (deps.loadCreate ?? loadCreate)(kind);

  const resolved = await resolveRefs(userId, input.refs ?? [], kind);
  if (!resolved.ok) return errorResult(resolved.message);
  const { uploaded } = resolved;

  const request: GenerateInput = {
    model: input.model,
    prompt: input.prompt,
    projectId: input.projectId,
    params,
    ignoreMissingTags: input.ignoreMissingTags,
  };
  const body =
    kind === "video"
      ? buildVideoBody(request, resolved.fields)
      : buildImageBody(request, resolved.fields);

  let response: Response;
  try {
    response = await create(userId, body);
  } catch (error) {
    // O serviço tira os próprios objetos da request (grant) em qualquer saída que não aceite a
    // tarefa, então nada é removido aqui: uma tarefa aceita pode ainda buscar o áudio.
    logError("mcp generate: service failed", error);
    return errorResult("Falha na geração.");
  }

  if (response.status >= 400) {
    // Recusa: os vídeos e áudios reenviados para esta chamada não servem a mais ninguém.
    await removeUploadedRefs(uploaded);
    return errorResult(serviceErrorMessage(await readJson(response)));
  }

  const initial = readGenerations(await readJson(response));
  if (!initial) {
    return errorResult("A geração foi aceita, mas a resposta veio em formato inesperado.");
  }
  const generations = input.wait ? await waitForGenerations(userId, initial) : initial;
  return okResult({ generations });
}

/** Tipo do modelo pelo catálogo: `image` ou `video`. Outros modelos (áudio, etc.) não são geráveis aqui. */
async function modelKindOf(
  modelId: string,
  injected?: () => Promise<Catalog>,
): Promise<{ ok: true; kind: ModelKind } | { ok: false; message: string }> {
  const getCatalog = injected ?? (await import("../../runware/catalog.ts")).getCatalog;
  let catalog;
  try {
    catalog = await getCatalog();
  } catch (error) {
    logError("mcp generate: catalog unavailable", error);
    return { ok: false, message: "Catálogo da Runware indisponível no momento." };
  }
  const model = catalog.find((entry) => entry.id === modelId);
  if (!model || (model.outputKind !== "image" && model.outputKind !== "video")) {
    return { ok: false, message: "Modelo não encontrado." };
  }
  return { ok: true, kind: model.outputKind };
}

/** Serviço de criação do tipo do modelo. Import dinâmico: o módulo é server-only. */
async function loadCreate(
  kind: ModelKind,
): Promise<(userId: string, body: unknown) => Promise<Response>> {
  if (kind === "video") {
    return (await import("../../services/video-generation.ts")).createVideoGeneration;
  }
  return (await import("../../services/image-generation.ts")).createImageGeneration;
}

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Consulta cada geração a cada 4 s até nenhuma estar `generating` ou passarem 50 s. Falha de uma
 * consulta não vira erro: a geração já foi paga, então vale o último estado conhecido.
 */
async function waitForGenerations(
  userId: string,
  initial: GenerationLike[],
): Promise<GenerationLike[]> {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  let latest = initial;
  while (latest.some(isGenerating) && Date.now() < deadline) {
    await sleep(Math.min(POLL_INTERVAL_MS, Math.max(0, deadline - Date.now())));
    latest = await refreshAll(userId, latest);
  }
  return latest;
}

async function refreshAll(userId: string, items: GenerationLike[]): Promise<GenerationLike[]> {
  const { refreshGeneration } = await import("../../services/generation-poll.ts");
  return Promise.all(
    items.map(async (item) => {
      try {
        const response = await refreshGeneration(userId, item.id, MCP_LINK_TTL_S);
        const next = response.ok ? readGeneration(await readJson(response)) : null;
        return next ?? item;
      } catch (error) {
        logError("mcp generate: poll failed", error);
        return item;
      }
    }),
  );
}
