import assert from "node:assert/strict";
import { test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { registerAllTools } from "./index.ts";

const EXPECTED = [
  "create_element",
  "create_project",
  "estimate",
  "get_balance",
  "get_generation",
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

const WRITE_TOOLS = ["create_element", "create_project", "update_assets"];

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

test("registerAllTools registra exatamente as 10 ferramentas do escopo", async () => {
  const { server, client } = await connect("11111111-1111-4111-8111-111111111111");
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((tool) => tool.name).sort(), EXPECTED);
  } finally {
    await client.close();
    await server.close();
  }
});

test("annotations: leitura com readOnlyHint e escrita sem destructiveHint", async () => {
  const { server, client } = await connect("11111111-1111-4111-8111-111111111111");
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

test("list_models expõe status com os quatro valores da rota e padrão live na descrição", async () => {
  const { server, client } = await connect("11111111-1111-4111-8111-111111111111");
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

test("list_assets rejeita escopo uploads antes de tocar no banco", async () => {
  const { server, client } = await connect("11111111-1111-4111-8111-111111111111");
  try {
    const result = await client.callTool({ name: "list_assets", arguments: { scope: "uploads" } });
    assert.equal(result.isError, true);
    const text = (result.content as { type: string; text: string }[])[0]?.text ?? "";
    assert.match(text, /uploads/);
    assert.match(text, /gallery/);
  } finally {
    await client.close();
    await server.close();
  }
});

test("list_models rejeita limit fora da faixa pelo schema", async () => {
  const { server, client } = await connect("11111111-1111-4111-8111-111111111111");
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
