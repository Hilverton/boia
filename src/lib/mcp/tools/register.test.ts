import assert from "node:assert/strict";
import { test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { deriveUploadTicketKey, verifyUploadTicket } from "../../upload-ticket.ts";

import { missingPromptTags } from "./estimate.ts";
import { registerAllTools } from "./index.ts";

const EXPECTED = [
  "create_element",
  "create_project",
  "create_upload",
  "estimate",
  "generate",
  "get_balance",
  "get_generation",
  "import_media",
  "list_assets",
  "list_elements",
  "list_models",
  "list_projects",
  "update_assets",
];

const READ_ONLY_TOOLS = [
  "estimate",
  "get_balance",
  "get_generation",
  "list_assets",
  "list_elements",
  "list_models",
  "list_projects",
];

const WRITE_TOOLS = [
  "create_element",
  "create_project",
  "create_upload",
  "generate",
  "import_media",
  "update_assets",
];

const USER = "11111111-1111-4111-8111-111111111111";

/** Liga um McpServer real a um cliente em memória e devolve os dois para o teste fechar. */
async function connect(userId: string) {
  const server = new McpServer({ name: "boia-test", version: "0.0.0" });
  registerAllTools(server, { userId });
  const client = new Client({ name: "boia-test-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { server, client };
}

/** Texto da primeira parte de uma resposta de ferramenta. */
function textOf(result: unknown): string {
  return ((result as { content: { type: string; text: string }[] }).content[0]?.text) ?? "";
}

/** Roda `fn` com variáveis de ambiente definidas (ou removidas com null) e restaura depois. */
async function withEnv(vars: Record<string, string | null>, fn: () => Promise<void>) {
  const saved = new Map<string, string | undefined>();
  for (const [name, value] of Object.entries(vars)) {
    saved.set(name, process.env[name]);
    if (value === null) delete process.env[name];
    else process.env[name] = value;
  }
  try {
    await fn();
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

test("registerAllTools registra exatamente as 13 ferramentas do escopo", async () => {
  const { server, client } = await connect(USER);
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((tool) => tool.name).sort(), EXPECTED);
  } finally {
    await client.close();
    await server.close();
  }
});

test("annotations: leitura com readOnlyHint e escrita sem destructiveHint", async () => {
  const { server, client } = await connect(USER);
  try {
    const { tools } = await client.listTools();
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    for (const name of READ_ONLY_TOOLS) {
      assert.equal(byName.get(name)?.annotations?.readOnlyHint, true, name);
    }
    for (const name of WRITE_TOOLS) {
      assert.equal(byName.get(name)?.annotations?.readOnlyHint, false, name);
      assert.equal(byName.get(name)?.annotations?.destructiveHint, false, name);
    }
  } finally {
    await client.close();
    await server.close();
  }
});

test("import_media é aberta ao mundo (openWorldHint) e create_upload é escrita", async () => {
  const { server, client } = await connect(USER);
  try {
    const { tools } = await client.listTools();
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    assert.equal(byName.get("import_media")?.annotations?.openWorldHint, true);
    assert.equal(byName.get("create_upload")?.annotations?.openWorldHint, undefined);
  } finally {
    await client.close();
    await server.close();
  }
});

test("list_models expõe status com os quatro valores da rota e padrão live na descrição", async () => {
  const { server, client } = await connect(USER);
  try {
    const { tools } = await client.listTools();
    const listModels = tools.find((tool) => tool.name === "list_models");
    const status = (listModels?.inputSchema.properties as Record<string, { enum?: string[] }>).status;
    assert.deepEqual(status?.enum, ["live", "deprecated", "coming-soon", "all"]);
    assert.match(listModels?.description ?? "", /padrão.*live|live.*padrão/i);
  } finally {
    await client.close();
    await server.close();
  }
});

test("list_assets rejeita escopo desconhecido antes de tocar no banco", async () => {
  const { server, client } = await connect(USER);
  try {
    const result = await client.callTool({ name: "list_assets", arguments: { scope: "favorites" } });
    assert.equal(result.isError, true);
    const text = textOf(result);
    assert.match(text, /favorites/);
    assert.match(text, /gallery/);
    assert.match(text, /uploads/);
    assert.match(text, /all/);
  } finally {
    await client.close();
    await server.close();
  }
});

test("list_assets com projectId e escopo uploads falha antes de tocar no banco", async () => {
  const { server, client } = await connect(USER);
  try {
    const result = await client.callTool({
      name: "list_assets",
      arguments: { scope: "uploads", projectId: "44444444-4444-4444-8444-444444444444" },
    });
    assert.equal(result.isError, true);
    assert.match(textOf(result), /projet/);
  } finally {
    await client.close();
    await server.close();
  }
});

test("list_models rejeita limit fora da faixa pelo schema", async () => {
  const { server, client } = await connect(USER);
  try {
    const result = await client.callTool({ name: "list_models", arguments: { limit: 500 } }).catch(
      (error: unknown) => ({ isError: true, error }),
    );
    assert.equal(result.isError, true);
  } finally {
    await client.close();
    await server.close();
  }
});

test("import_media recusa link http e IP interno sem nenhuma conexão", async () => {
  const { server, client } = await connect(USER);
  try {
    const plain = await client.callTool({
      name: "import_media",
      arguments: { url: "http://example.com/a.png" },
    });
    assert.equal(plain.isError, true);
    assert.equal(textOf(plain), "Só são aceitos links https.");

    const loopback = await client.callTool({
      name: "import_media",
      arguments: { url: "https://127.0.0.1/a.png" },
    });
    assert.equal(loopback.isError, true);
    assert.equal(textOf(loopback), "O endereço do link não é público.");
  } finally {
    await client.close();
    await server.close();
  }
});

test("create_upload sem a chave de serviço falha fechado, sem devolver comando", async () => {
  await withEnv({ SUPABASE_SERVICE_ROLE_KEY: null, NEXT_PUBLIC_SITE_URL: "https://app.example.test" }, async () => {
    const { server, client } = await connect(USER);
    try {
      const result = await client.callTool({ name: "create_upload", arguments: {} });
      assert.equal(result.isError, true);
      assert.equal(textOf(result).includes("curl"), false);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

test("create_upload sem origem pública falha fechado, sem devolver comando", async () => {
  await withEnv({ SUPABASE_SERVICE_ROLE_KEY: "service-role-key-for-tests-A", NEXT_PUBLIC_SITE_URL: null }, async () => {
    const { server, client } = await connect(USER);
    try {
      const result = await client.callTool({ name: "create_upload", arguments: {} });
      assert.equal(result.isError, true);
      assert.equal(textOf(result).includes("curl"), false);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

test("create_upload devolve comando curl com ticket válido; o filename vira só rótulo", async () => {
  const secret = "service-role-key-for-tests-A";
  await withEnv({ SUPABASE_SERVICE_ROLE_KEY: secret, NEXT_PUBLIC_SITE_URL: "https://app.example.test/" }, async () => {
    const { server, client } = await connect(USER);
    try {
      const result = await client.callTool({
        name: "create_upload",
        arguments: { filename: 'rel "final";rm -rf.png' },
      });
      assert.notEqual(result.isError, true);
      const body = JSON.parse(textOf(result)) as {
        assetId: string;
        command: string;
        expiresInSeconds: number;
      };
      assert.equal(body.expiresInSeconds, 600);
      assert.match(body.assetId, /^[0-9a-f-]{36}$/);

      const prefix = 'curl --fail -X PUT --upload-file "<ARQUIVO>" "https://app.example.test/api/mcp/upload?ticket=';
      assert.ok(body.command.startsWith(prefix), body.command);
      assert.ok(body.command.endsWith('"'), body.command);
      assert.equal(body.command.includes("rm -rf"), false, "o filename não entra no comando");
      assert.equal(body.command.includes(";"), false);

      const ticket = body.command.slice(prefix.length, -1);
      const checked = verifyUploadTicket(ticket, deriveUploadTicketKey(secret)!, Math.floor(Date.now() / 1000));
      assert.equal(checked.ok, true);
      if (checked.ok) {
        assert.equal(checked.payload.userId, USER);
        assert.equal(checked.payload.uploadId, body.assetId);
        assert.equal(checked.payload.label, 'rel "final";rm -rf.png');
      }
    } finally {
      await client.close();
      await server.close();
    }
  });
});

/** Texto do erro de uma chamada que deve falhar (lançado pelo SDK ou com isError), ou null se passou. */
async function failureOf(call: Promise<unknown>): Promise<string | null> {
  let result: unknown;
  try {
    result = await call;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return (result as { isError?: boolean }).isError === true ? textOf(result) : null;
}

const NO_SUPABASE = { NEXT_PUBLIC_SUPABASE_URL: null, SUPABASE_SERVICE_ROLE_KEY: null };
const GEN_ID = "44444444-4444-4444-8444-444444444444";

test("estimate: params.ratio é recusado pelo schema; o campo é aspectRatio e prompt é opcional", async () => {
  const { server, client } = await connect(USER);
  try {
    const { tools } = await client.listTools();
    const estimate = tools.find((tool) => tool.name === "estimate");
    const props = estimate?.inputSchema.properties as Record<
      string,
      { properties?: Record<string, unknown>; additionalProperties?: boolean }
    >;
    assert.deepEqual(Object.keys(props.params?.properties ?? {}).sort(), [
      "aspectRatio",
      "count",
      "duration",
      "quality",
      "resolution",
    ]);
    assert.equal(props.params?.additionalProperties, false);
    assert.ok("prompt" in props, "prompt entra no schema");
    assert.deepEqual(estimate?.inputSchema.required, ["model"]);

    const failure = await failureOf(
      client.callTool({ name: "estimate", arguments: { model: "modelo-x", params: { ratio: "16:9" } } }),
    );
    assert.notEqual(failure, null, "ratio precisa ser recusado, não descartado");
    assert.match(failure ?? "", /ratio/);
  } finally {
    await client.close();
    await server.close();
  }
});

test("update_assets: isFavorite e projectId são opcionais; ids segue obrigatório", async () => {
  const { server, client } = await connect(USER);
  try {
    const { tools } = await client.listTools();
    const update = tools.find((tool) => tool.name === "update_assets");
    assert.deepEqual(update?.inputSchema.required, ["ids"]);
    const props = update?.inputSchema.properties ?? {};
    assert.ok("isFavorite" in props && "projectId" in props);
  } finally {
    await client.close();
    await server.close();
  }
});

test("update_assets sem isFavorite nem projectId falha antes de tocar no banco", async () => {
  await withEnv(NO_SUPABASE, async () => {
    const { server, client } = await connect(USER);
    try {
      const failure = await failureOf(
        client.callTool({ name: "update_assets", arguments: { ids: [GEN_ID] } }),
      );
      assert.equal(failure, "Informe isFavorite, projectId ou ambos.");
    } finally {
      await client.close();
      await server.close();
    }
  });
});

test("missingPromptTags: prompt sem @tag não consulta elementos", async () => {
  const result = await missingPromptTags(USER, "uma praia ao pôr do sol", async () => {
    throw new Error("não deveria consultar");
  });
  assert.deepEqual(result, { ok: true, missingTags: [] });
});

test("missingPromptTags: tag com elemento sai da lista, a inexistente fica; a consulta recebe as tags", async () => {
  let asked: readonly string[] = [];
  const result = await missingPromptTags(USER, "Use @ana e @bob, depois @ana de novo", async (handles) => {
    asked = handles;
    return new Set(["ana"]);
  });
  assert.deepEqual(asked, ["ana", "bob"]);
  assert.deepEqual(result, { ok: true, missingTags: ["bob"] });
});

test("missingPromptTags: falha ao consultar vira erro em pt-BR, sem missingTags", async () => {
  const result = await missingPromptTags(USER, "@ana", async () => {
    throw new Error("banco fora");
  });
  assert.deepEqual(result, {
    ok: false,
    message: "Não foi possível consultar os elementos do prompt agora.",
  });
});

test("missingPromptTags sem banco configurado falha fechado, sem missingTags", async () => {
  await withEnv(NO_SUPABASE, async () => {
    const result = await missingPromptTags(USER, "@ana");
    assert.equal(result.ok, false);
    assert.equal("missingTags" in result, false);
  });
});
