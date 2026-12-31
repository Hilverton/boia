import assert from "node:assert/strict";
import { test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { apiBillingMessages } from "../../../i18n/messages/api-billing.ts";
import { toolDenial, type AccessReads, type AccessUser } from "../../billing/enforce.ts";
import type { GateAction } from "../../billing/gate.ts";
import type { CurrentAccess, PlanKey } from "../../billing/plans.ts";

import { type AdminClient, type ToolGate } from "./deps.ts";
import { registerElementTools, type ElementToolDeps } from "./elements.ts";
import { makeElement } from "./element-test-store.ts";
import { registerGenerateTools, type GenerateToolDeps } from "./generate.ts";
import { registerProjectTools, type ProjectToolDeps } from "./projects.ts";

// Bloqueio por plano das ferramentas que gravam ou gastam (generate, create_element, create_project).
// Cada teste liga uma ferramenta real a um cliente MCP, com o bloqueio real (`toolDenial`) sobre
// leituras falsas e com o banco, o catálogo e os serviços falsos: nenhum banco real é usado.

const T = apiBillingMessages["pt-BR"];
const USER = "11111111-1111-4111-8111-111111111111";
const PROJECT = "22222222-2222-4222-8222-222222222222";
const ASSET = "33333333-3333-4333-8333-333333333333";
const ON = { BILLING_ENFORCEMENT: "on" };
const OFF = {};

const CONFIRMED: AccessUser = {
  id: USER,
  email: "pessoa@example.com",
  email_confirmed_at: "2026-01-01T00:00:00Z",
  confirmation_sent_at: "2026-01-01T00:00:00Z",
};

type Scenario = {
  env?: Record<string, string | undefined>;
  plan?: PlanKey | null;
  counts?: Partial<Record<GateAction, number>>;
  failUser?: boolean;
  failAccess?: boolean;
  failCount?: boolean;
};

type Asked = { userId: string; action: GateAction };

/** Bloqueio real (`toolDenial`) sobre leituras falsas. Anota cada pedido: quem e qual ação. */
function gateFor(scenario: Scenario, asked: Asked[]): ToolGate {
  const reads: AccessReads = {
    access: async (): Promise<CurrentAccess> => {
      if (scenario.failAccess) throw new Error("falha simulada no acesso");
      return { plan: scenario.plan ?? null, late: false, accessUntil: null };
    },
    count: async (action) => {
      if (scenario.failCount) throw new Error("falha simulada na contagem");
      return scenario.counts?.[action] ?? 0;
    },
  };
  return async (userId, action) => {
    asked.push({ userId, action });
    return toolDenial({
      env: scenario.env ?? ON,
      userId,
      action,
      loadUser: async () => {
        if (scenario.failUser) throw new Error("falha simulada no Auth");
        return CONFIRMED;
      },
      reads,
    });
  };
}

/** Banco falso: anota cada tabela tocada e cada linha gravada. Qualquer uso conta como efeito. */
function fakeAdmin(effects: string[], row: Record<string, unknown>, inserted: unknown[] = []) {
  const admin = {
    from: (table: string) => {
      effects.push(`from:${table}`);
      return {
        insert: (values: unknown) => {
          effects.push(`insert:${table}`);
          inserted.push(values);
          return {
            select: () => ({ single: async () => ({ data: row, error: null }) }),
          };
        },
      };
    },
  };
  return admin as unknown as AdminClient;
}

/** Liga uma ferramenta a um cliente em memória, chama uma vez e fecha tudo. */
async function callTool(
  register: (server: McpServer) => void,
  name: string,
  args: Record<string, unknown>,
) {
  const server = new McpServer({ name: "boia-test", version: "0.0.0" });
  register(server);
  const client = new Client({ name: "boia-test-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    return await client.callTool({ name, arguments: args });
  } finally {
    await client.close();
    await server.close();
  }
}

function textOf(result: unknown): string {
  const content = (result as { content?: Array<{ type: string; text?: string }> }).content ?? [];
  return content[0]?.text ?? "";
}

function isError(result: unknown): boolean {
  return (result as { isError?: boolean }).isError === true;
}

// ---------------------------------------------------------------- generate

type Catalog = Awaited<ReturnType<NonNullable<GenerateToolDeps["catalog"]>>>;

const CATALOG = [
  { id: "modelo-imagem", outputKind: "image" },
  { id: "modelo-video", outputKind: "video" },
] as unknown as Catalog;

function generateDeps(scenario: Scenario, asked: Asked[]) {
  const catalogCalls: string[] = [];
  const createCalls: Array<{ userId: string; body: unknown }> = [];
  const deps: GenerateToolDeps = {
    gate: gateFor(scenario, asked),
    catalog: async () => {
      catalogCalls.push("catalog");
      return CATALOG;
    },
    loadCreate: async () => async (userId, body) => {
      createCalls.push({ userId, body });
      return Response.json({ generations: [{ id: "gen-1", status: "generating" }] }, { status: 202 });
    },
  };
  return { deps, catalogCalls, createCalls };
}

function generateArgs(model: string, extra: Record<string, unknown> = {}) {
  return { model, prompt: "um gato", projectId: PROJECT, ...extra };
}

test("generate sem assinatura: nega antes de catálogo, referências e Runware", async () => {
  const asked: Asked[] = [];
  const { deps, catalogCalls, createCalls } = generateDeps({ plan: null }, asked);
  const result = await callTool(
    (server) => registerGenerateTools(server, { userId: USER }, deps),
    "generate",
    generateArgs("modelo-imagem", { refs: [{ assetId: ASSET, role: "reference" }] }),
  );
  assert.equal(isError(result), true);
  assert.equal(textOf(result), T.subscriptionRequired);
  assert.deepEqual(catalogCalls, []);
  assert.deepEqual(createCalls, []);
  assert.deepEqual(asked, [{ userId: USER, action: "generate" }]);
});

test("generate sem assinatura com vídeo: nega antes do serviço de vídeo", async () => {
  const asked: Asked[] = [];
  const { deps, catalogCalls, createCalls } = generateDeps({ plan: null }, asked);
  const result = await callTool(
    (server) => registerGenerateTools(server, { userId: USER }, deps),
    "generate",
    generateArgs("modelo-video", { params: { duration: 5 } }),
  );
  assert.equal(textOf(result), T.subscriptionRequired);
  assert.deepEqual(createCalls, []);
  assert.equal(catalogCalls.length, 0);
});

test("generate com falha na leitura do acesso: nega com indisponível, sem efeito", async () => {
  const asked: Asked[] = [];
  const { deps, catalogCalls, createCalls } = generateDeps(
    { plan: "completo", failAccess: true },
    asked,
  );
  const result = await callTool(
    (server) => registerGenerateTools(server, { userId: USER }, deps),
    "generate",
    generateArgs("modelo-imagem"),
  );
  assert.equal(isError(result), true);
  assert.equal(textOf(result), T.unavailable);
  assert.deepEqual(catalogCalls, []);
  assert.deepEqual(createCalls, []);
});

test("generate com falha ao ler o usuário: nega com indisponível, sem efeito", async () => {
  const asked: Asked[] = [];
  const { deps, createCalls } = generateDeps({ plan: "completo", failUser: true }, asked);
  const result = await callTool(
    (server) => registerGenerateTools(server, { userId: USER }, deps),
    "generate",
    generateArgs("modelo-imagem"),
  );
  assert.equal(textOf(result), T.unavailable);
  assert.deepEqual(createCalls, []);
});

test("generate essencial passa: gerar não tem teto no Essencial", async () => {
  const asked: Asked[] = [];
  const { deps, catalogCalls, createCalls } = generateDeps({ plan: "essencial" }, asked);
  const result = await callTool(
    (server) => registerGenerateTools(server, { userId: USER }, deps),
    "generate",
    generateArgs("modelo-imagem"),
  );
  assert.equal(isError(result), false);
  assert.equal(catalogCalls.length, 1);
  assert.deepEqual(createCalls.map((call) => call.userId), [USER]);
});

test("generate completo passa e chega ao serviço com o usuário do contexto", async () => {
  const asked: Asked[] = [];
  const { deps, createCalls } = generateDeps({ plan: "completo" }, asked);
  const result = await callTool(
    (server) => registerGenerateTools(server, { userId: USER }, deps),
    "generate",
    generateArgs("modelo-video", { params: { duration: 5 } }),
  );
  assert.equal(isError(result), false, textOf(result));
  assert.deepEqual(createCalls.map((call) => call.userId), [USER]);
  assert.deepEqual(asked, [{ userId: USER, action: "generate" }]);
});

test("generate com flag desligada passa mesmo sem assinatura", async () => {
  const asked: Asked[] = [];
  const { deps, createCalls } = generateDeps({ plan: null, env: OFF }, asked);
  const result = await callTool(
    (server) => registerGenerateTools(server, { userId: USER }, deps),
    "generate",
    generateArgs("modelo-imagem"),
  );
  assert.equal(isError(result), false, textOf(result));
  assert.equal(createCalls.length, 1);
});

// ---------------------------------------------------------------- create_project

function projectDeps(scenario: Scenario, asked: Asked[], effects: string[], inserted: unknown[]) {
  const row = { id: PROJECT, name: "Projeto", is_private: true, created_at: "2026-12-30", updated_at: "2026-12-30" };
  const deps: ProjectToolDeps = {
    gate: gateFor(scenario, asked),
    admin: () => fakeAdmin(effects, row, inserted),
    toProjectItem: ((item: { id: string }) => ({ id: item.id })) as unknown as NonNullable<
      ProjectToolDeps["toProjectItem"]
    >,
  };
  return deps;
}

const PROJECT_ARGS = { name: "Projeto", isPrivate: true };

test("create_project sem assinatura: nega sem gravar", async () => {
  const asked: Asked[] = [];
  const effects: string[] = [];
  const result = await callTool(
    (server) => registerProjectTools(server, { userId: USER }, projectDeps({ plan: null }, asked, effects, [])),
    "create_project",
    PROJECT_ARGS,
  );
  assert.equal(isError(result), true);
  assert.equal(textOf(result), T.subscriptionRequired);
  assert.deepEqual(effects, []);
  assert.deepEqual(asked, [{ userId: USER, action: "project_create" }]);
});

test("create_project essencial com 3 projetos (teto): nega sem gravar", async () => {
  const effects: string[] = [];
  const result = await callTool(
    (server) =>
      registerProjectTools(
        server,
        { userId: USER },
        projectDeps({ plan: "essencial", counts: { project_create: 3 } }, [], effects, []),
      ),
    "create_project",
    PROJECT_ARGS,
  );
  assert.equal(textOf(result), T.planLimitProjects(3));
  assert.deepEqual(effects, []);
});

test("create_project essencial com 2 projetos passa e grava para o usuário do contexto", async () => {
  const effects: string[] = [];
  const inserted: unknown[] = [];
  const result = await callTool(
    (server) =>
      registerProjectTools(
        server,
        { userId: USER },
        projectDeps({ plan: "essencial", counts: { project_create: 2 } }, [], effects, inserted),
      ),
    "create_project",
    PROJECT_ARGS,
  );
  assert.equal(isError(result), false, textOf(result));
  assert.deepEqual(effects, ["from:projects", "insert:projects"]);
  assert.equal((inserted[0] as { owner_id: string }).owner_id, USER);
});

test("create_project completo passa sem contar projetos", async () => {
  const effects: string[] = [];
  const result = await callTool(
    (server) =>
      registerProjectTools(
        server,
        { userId: USER },
        projectDeps({ plan: "completo", counts: { project_create: 50 } }, [], effects, []),
      ),
    "create_project",
    PROJECT_ARGS,
  );
  assert.equal(isError(result), false, textOf(result));
  assert.deepEqual(effects, ["from:projects", "insert:projects"]);
});

test("create_project com falha na leitura do acesso: nega com indisponível, sem gravar", async () => {
  const effects: string[] = [];
  const result = await callTool(
    (server) =>
      registerProjectTools(
        server,
        { userId: USER },
        projectDeps({ plan: "completo", failAccess: true }, [], effects, []),
      ),
    "create_project",
    PROJECT_ARGS,
  );
  assert.equal(textOf(result), T.unavailable);
  assert.deepEqual(effects, []);
});

test("create_project com flag desligada passa mesmo no teto", async () => {
  const effects: string[] = [];
  const result = await callTool(
    (server) =>
      registerProjectTools(
        server,
        { userId: USER },
        projectDeps({ plan: "essencial", counts: { project_create: 3 }, env: OFF }, [], effects, []),
      ),
    "create_project",
    PROJECT_ARGS,
  );
  assert.equal(isError(result), false, textOf(result));
  assert.deepEqual(effects, ["from:projects", "insert:projects"]);
});

// ---------------------------------------------------------------- create_element

function elementDeps(
  scenario: Scenario,
  asked: Asked[],
  effects: string[],
  inserted: unknown[] = [],
  assets: string[] = [],
) {
  const deps: ElementToolDeps = {
    gate: gateFor(scenario, asked),
    admin: () => fakeAdmin(effects, makeElement({ owner_id: USER }) as unknown as Record<string, unknown>, inserted),
    loadAssetImages: async (_userId, assetIds) => {
      assets.push(...assetIds);
      return { ok: true, images: [] };
    },
  };
  return deps;
}

const ELEMENT_ARGS = { name: "Ana", kind: "personagem" };

test("create_element sem assinatura: nega sem ler referências nem gravar", async () => {
  const asked: Asked[] = [];
  const effects: string[] = [];
  const assets: string[] = [];
  const result = await callTool(
    (server) =>
      registerElementTools(server, { userId: USER }, elementDeps({ plan: null }, asked, effects, [], assets)),
    "create_element",
    { ...ELEMENT_ARGS, assetIds: [ASSET] },
  );
  assert.equal(isError(result), true);
  assert.equal(textOf(result), T.subscriptionRequired);
  assert.deepEqual(effects, []);
  assert.deepEqual(assets, []);
  assert.deepEqual(asked, [{ userId: USER, action: "element_create" }]);
});

test("create_element essencial com 15 elementos (teto): nega sem gravar", async () => {
  const effects: string[] = [];
  const result = await callTool(
    (server) =>
      registerElementTools(
        server,
        { userId: USER },
        elementDeps({ plan: "essencial", counts: { element_create: 15 } }, [], effects),
      ),
    "create_element",
    ELEMENT_ARGS,
  );
  assert.equal(textOf(result), T.planLimitElements(15));
  assert.deepEqual(effects, []);
});

test("create_element essencial com 14 elementos passa e grava", async () => {
  const effects: string[] = [];
  const inserted: unknown[] = [];
  const result = await callTool(
    (server) =>
      registerElementTools(
        server,
        { userId: USER },
        elementDeps({ plan: "essencial", counts: { element_create: 14 } }, [], effects, inserted),
      ),
    "create_element",
    ELEMENT_ARGS,
  );
  assert.equal(isError(result), false, textOf(result));
  assert.deepEqual(effects, ["from:elements", "insert:elements"]);
  assert.equal((inserted[0] as { owner_id: string }).owner_id, USER);
});

test("create_element completo passa sem contar elementos", async () => {
  const effects: string[] = [];
  const result = await callTool(
    (server) =>
      registerElementTools(
        server,
        { userId: USER },
        elementDeps({ plan: "completo", counts: { element_create: 40 } }, [], effects),
      ),
    "create_element",
    ELEMENT_ARGS,
  );
  assert.equal(isError(result), false, textOf(result));
  assert.deepEqual(effects, ["from:elements", "insert:elements"]);
});

test("create_element com falha na leitura da contagem: nega com indisponível, sem ler referências nem gravar", async () => {
  const effects: string[] = [];
  const asked: Asked[] = [];
  const assets: string[] = [];
  const result = await callTool(
    (server) =>
      registerElementTools(
        server,
        { userId: USER },
        elementDeps({ plan: "essencial", failCount: true }, asked, effects, [], assets),
      ),
    "create_element",
    { ...ELEMENT_ARGS, assetIds: [ASSET] },
  );
  assert.equal(textOf(result), T.unavailable);
  assert.deepEqual(effects, []);
});

test("create_element com flag desligada passa mesmo sem assinatura", async () => {
  const effects: string[] = [];
  const result = await callTool(
    (server) =>
      registerElementTools(server, { userId: USER }, elementDeps({ plan: null, env: OFF }, [], effects)),
    "create_element",
    ELEMENT_ARGS,
  );
  assert.equal(isError(result), false, textOf(result));
  assert.deepEqual(effects, ["from:elements", "insert:elements"]);
});
