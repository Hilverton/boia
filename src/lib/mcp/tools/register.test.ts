import assert from "node:assert/strict";
import { test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { deriveUploadTicketKey, signUploadTicket, verifyUploadTicket } from "../../upload-ticket.ts";

import { ASSET_NOT_FOUND, type AssetImagesOutcome } from "./element-assets.ts";
import type { ElementStore } from "./element-store.ts";
import { createFakeStore, ELEMENT, makeElement, makeImage, OTHER, OTHER_ELEMENT } from "./element-test-store.ts";
import { registerElementTools } from "./elements.ts";
import { missingPromptTags } from "./estimate.ts";
import { registerAllTools } from "./index.ts";
import { registerMediaTools } from "./media.ts";
import { COMPLETE_MESSAGES, type UploadPorts } from "./upload-complete.ts";
import { FakeUploadPorts, pngBytes } from "./upload-test-ports.ts";

const EXPECTED = [
  "complete_upload",
  "create_element",
  "create_project",
  "create_upload",
  "delete_element",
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
  "update_element",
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
  "complete_upload",
  "create_element",
  "create_project",
  "create_upload",
  "generate",
  "import_media",
  "update_assets",
  "update_element",
];

/** Escrita destrutiva: apaga dados e arquivos, por isso `destructiveHint: true`. */
const DESTRUCTIVE_TOOLS = ["delete_element"];

const USER = "11111111-1111-4111-8111-111111111111";
const STRANGER = "99999999-9999-4999-8999-999999999999";
const UUID_RE = /^[0-9a-f-]{36}$/;
const MAX_UPLOAD = 25 * 1024 * 1024;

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

/** Como `connect`, mas só com as ferramentas de mídia e portas falsas no lugar do Supabase e do R2. */
async function connectMedia(userId: string, ports: UploadPorts) {
  const server = new McpServer({ name: "boia-test", version: "0.0.0" });
  registerMediaTools(server, { userId }, ports);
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

test("registerAllTools registra exatamente as 16 ferramentas do escopo", async () => {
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
    for (const name of DESTRUCTIVE_TOOLS) {
      assert.equal(byName.get(name)?.annotations?.readOnlyHint, false, name);
      assert.equal(byName.get(name)?.annotations?.destructiveHint, true, name);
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

test("create_upload sem a chave de serviço falha fechado, sem assinar nada", async () => {
  const ports = new FakeUploadPorts();
  await withEnv({ SUPABASE_SERVICE_ROLE_KEY: null }, async () => {
    const { server, client } = await connectMedia(USER, ports);
    try {
      const result = await client.callTool({ name: "create_upload", arguments: { sizeBytes: 100 } });
      assert.equal(result.isError, true);
      assert.equal(textOf(result).includes("curl"), false);
      assert.deepEqual(ports.calls, []);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

test("create_upload devolve curl para a URL assinada e um ticket com o tamanho e o id do provisório do servidor", async () => {
  const secret = "service-role-key-for-tests-A";
  const ports = new FakeUploadPorts();
  await withEnv({ SUPABASE_SERVICE_ROLE_KEY: secret }, async () => {
    const { server, client } = await connectMedia(USER, ports);
    try {
      const result = await client.callTool({
        name: "create_upload",
        arguments: { filename: 'rel "final";rm -rf.png', sizeBytes: 2048 },
      });
      assert.notEqual(result.isError, true);
      const body = JSON.parse(textOf(result)) as {
        assetId: string;
        command: string;
        ticket: string;
        expiresInSeconds: number;
      };
      assert.equal(body.expiresInSeconds, 600);
      assert.match(body.assetId, UUID_RE);
      // O curl leva a URL assinada devolvida pelo armazenamento, e só ela; o filename não entra nele.
      assert.equal(
        body.command,
        `curl --fail -X PUT --upload-file "<ARQUIVO>" "https://storage.test/pending/${USER}/${body.assetId}?size=2048&expires=600"`,
      );
      assert.equal(body.command.includes("rm -rf"), false);
      // A chave do provisório é do servidor: userId da sessão e id do próprio ticket.
      assert.deepEqual(ports.calls, [`signPending pending/${USER}/${body.assetId} 2048 600`]);

      const checked = verifyUploadTicket(body.ticket, deriveUploadTicketKey(secret)!, Math.floor(Date.now() / 1000));
      assert.equal(checked.ok, true);
      if (checked.ok) {
        assert.equal(checked.payload.userId, USER);
        assert.equal(checked.payload.uploadId, body.assetId);
        assert.equal(checked.payload.label, 'rel "final";rm -rf.png');
        assert.equal(checked.payload.sizeBytes, 2048);
      }
    } finally {
      await client.close();
      await server.close();
    }
  });
});

test("create_upload: sizeBytes ausente, zero, fracionário, texto ou acima de 25 MB é recusado pelo schema; 25 MB exatos passam", async () => {
  const ports = new FakeUploadPorts();
  const refused: Record<string, unknown>[] = [{}, { sizeBytes: 0 }, { sizeBytes: 1.5 }, { sizeBytes: MAX_UPLOAD + 1 }, { sizeBytes: "100" }];
  await withEnv({ SUPABASE_SERVICE_ROLE_KEY: "service-role-key-for-tests-A" }, async () => {
    const { server, client } = await connectMedia(USER, ports);
    try {
      for (const args of refused) {
        const failure = await failureOf(client.callTool({ name: "create_upload", arguments: args }));
        assert.notEqual(failure, null, JSON.stringify(args));
      }
      assert.deepEqual(ports.calls, [], "nenhum provisório foi assinado");
      const control = await client.callTool({ name: "create_upload", arguments: { sizeBytes: MAX_UPLOAD } });
      assert.notEqual(control.isError, true);
      assert.equal(ports.calls.length, 1);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

test("create_upload: falha ao assinar vira erro fechado, sem ticket nem comando", async () => {
  const ports = new FakeUploadPorts();
  ports.failures.set("signPending", new Error("no credentials"));
  await withEnv({ SUPABASE_SERVICE_ROLE_KEY: "service-role-key-for-tests-A" }, async () => {
    const { server, client } = await connectMedia(USER, ports);
    try {
      const result = await client.callTool({ name: "create_upload", arguments: { sizeBytes: 100 } });
      assert.equal(result.isError, true);
      const text = textOf(result);
      assert.equal(text.includes("curl"), false);
      assert.equal(text.includes("ticket"), false);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

test("complete_upload recusa ticket de outro usuário, expirado ou assinado por outra chave, sem tocar em nada", async () => {
  const secret = "service-role-key-for-tests-A";
  const ports = new FakeUploadPorts();
  await withEnv({ SUPABASE_SERVICE_ROLE_KEY: secret }, async () => {
    const key = deriveUploadTicketKey(secret)!;
    const now = Math.floor(Date.now() / 1000);
    const base = { uploadId: crypto.randomUUID(), label: "a.png", sizeBytes: 10 };
    const cases: [string, string][] = [
      [COMPLETE_MESSAGES.notFound, signUploadTicket({ userId: STRANGER, ...base, exp: now + 600 }, key)],
      [COMPLETE_MESSAGES.expired, signUploadTicket({ userId: USER, ...base, exp: now - 1 }, key)],
      [COMPLETE_MESSAGES.invalidTicket, signUploadTicket({ userId: USER, ...base, exp: now + 600 }, deriveUploadTicketKey("outra-chave-de-teste")!)],
    ];
    const { server, client } = await connectMedia(USER, ports);
    try {
      for (const [message, ticket] of cases) {
        const result = await client.callTool({ name: "complete_upload", arguments: { ticket } });
        assert.equal(result.isError, true, message);
        assert.equal(textOf(result), message);
      }
      assert.deepEqual(ports.calls, [], "nenhuma porta foi chamada");
    } finally {
      await client.close();
      await server.close();
    }
  });
});

test("complete_upload sem a chave de serviço falha fechado, sem tocar em nada", async () => {
  const ports = new FakeUploadPorts();
  await withEnv({ SUPABASE_SERVICE_ROLE_KEY: null }, async () => {
    const { server, client } = await connectMedia(USER, ports);
    try {
      const result = await client.callTool({ name: "complete_upload", arguments: { ticket: "a.b" } });
      assert.equal(result.isError, true);
      assert.equal(textOf(result), "Envio por link indisponível no momento.");
      assert.deepEqual(ports.calls, []);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

test("complete_upload: ticket vazio ou acima de 2048 caracteres é recusado pelo schema", async () => {
  const ports = new FakeUploadPorts();
  await withEnv({ SUPABASE_SERVICE_ROLE_KEY: "service-role-key-for-tests-A" }, async () => {
    const { server, client } = await connectMedia(USER, ports);
    try {
      for (const ticket of ["", "a".repeat(2049)]) {
        const failure = await failureOf(client.callTool({ name: "complete_upload", arguments: { ticket } }));
        assert.notEqual(failure, null, `ticket de ${ticket.length} caracteres`);
      }
      assert.deepEqual(ports.calls, []);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

test("complete_upload pelo MCP: sem objeto pede o curl; com o objeto, grava e devolve assetId, kind e label", async () => {
  const secret = "service-role-key-for-tests-A";
  const ports = new FakeUploadPorts();
  await withEnv({ SUPABASE_SERVICE_ROLE_KEY: secret }, async () => {
    const key = deriveUploadTicketKey(secret)!;
    const now = Math.floor(Date.now() / 1000);
    const uploadId = crypto.randomUUID();
    const ticket = signUploadTicket(
      { userId: USER, uploadId, label: "foto.png", sizeBytes: 64, exp: now + 600 },
      key,
    );
    const path = `pending/${USER}/${uploadId}`;
    const { server, client } = await connectMedia(USER, ports);
    try {
      const early = await client.callTool({ name: "complete_upload", arguments: { ticket } });
      assert.equal(early.isError, true);
      assert.equal(textOf(early), COMPLETE_MESSAGES.missing);

      ports.objects.set(path, pngBytes(64));
      const done = await client.callTool({ name: "complete_upload", arguments: { ticket } });
      assert.notEqual(done.isError, true);
      assert.deepEqual(JSON.parse(textOf(done)), { assetId: uploadId, kind: "image", label: "foto.png" });
      assert.equal(ports.objects.has(path), false, "o provisório foi apagado");

      const again = await client.callTool({ name: "complete_upload", arguments: { ticket } });
      assert.deepEqual(JSON.parse(textOf(again)), { assetId: uploadId, kind: "image", label: "foto.png" });
      assert.equal(ports.rows.size, 1, "a segunda chamada não duplica");
    } finally {
      await client.close();
      await server.close();
    }
  });
});

const UPLOAD_LIMIT_MESSAGE = "Muitos envios em pouco tempo. Tente novamente em instantes.";

test("create_upload: 20 envios por minuto por usuário; o 21º é recusado antes de assinar nada", async () => {
  const ports = new FakeUploadPorts();
  const user = crypto.randomUUID();
  await withEnv({ SUPABASE_SERVICE_ROLE_KEY: "service-role-key-for-tests-A" }, async () => {
    const { server, client } = await connectMedia(user, ports);
    try {
      for (let sent = 1; sent <= 20; sent += 1) {
        const result = await client.callTool({ name: "create_upload", arguments: { sizeBytes: 100 } });
        assert.notEqual(result.isError, true, `envio ${sent}`);
      }
      assert.equal(ports.calls.length, 20);
      const refused = await client.callTool({ name: "create_upload", arguments: { sizeBytes: 100 } });
      assert.equal(refused.isError, true);
      assert.equal(textOf(refused), UPLOAD_LIMIT_MESSAGE);
      assert.equal(ports.calls.length, 20, "o 21º não assina nada");
    } finally {
      await client.close();
      await server.close();
    }
  });
});

test("complete_upload: 20 chamadas por minuto por usuário; a 21ª é recusada antes de olhar o ticket", async () => {
  const ports = new FakeUploadPorts();
  const user = crypto.randomUUID();
  await withEnv({ SUPABASE_SERVICE_ROLE_KEY: "service-role-key-for-tests-A" }, async () => {
    const { server, client } = await connectMedia(user, ports);
    try {
      for (let sent = 1; sent <= 20; sent += 1) {
        const result = await client.callTool({ name: "complete_upload", arguments: { ticket: "lixo" } });
        assert.equal(textOf(result), COMPLETE_MESSAGES.invalidTicket, `chamada ${sent}`);
      }
      const refused = await client.callTool({ name: "complete_upload", arguments: { ticket: "lixo" } });
      assert.equal(refused.isError, true);
      assert.equal(textOf(refused), UPLOAD_LIMIT_MESSAGE);
      assert.deepEqual(ports.calls, [], "nenhuma porta foi chamada");
    } finally {
      await client.close();
      await server.close();
    }
  });
});

test("create_upload e complete_upload têm contadores separados, e o limite vale por usuário", async () => {
  const ports = new FakeUploadPorts();
  const user = crypto.randomUUID();
  const other = crypto.randomUUID();
  await withEnv({ SUPABASE_SERVICE_ROLE_KEY: "service-role-key-for-tests-A" }, async () => {
    const mine = await connectMedia(user, ports);
    const theirs = await connectMedia(other, ports);
    try {
      for (let sent = 1; sent <= 20; sent += 1) {
        await mine.client.callTool({ name: "create_upload", arguments: { sizeBytes: 100 } });
      }
      const refused = await mine.client.callTool({ name: "create_upload", arguments: { sizeBytes: 100 } });
      assert.equal(textOf(refused), UPLOAD_LIMIT_MESSAGE, "criar está esgotado");

      const complete = await mine.client.callTool({ name: "complete_upload", arguments: { ticket: "lixo" } });
      assert.equal(textOf(complete), COMPLETE_MESSAGES.invalidTicket, "completar tem contador próprio");

      const otherCreate = await theirs.client.callTool({ name: "create_upload", arguments: { sizeBytes: 100 } });
      assert.notEqual(otherCreate.isError, true, "outro usuário não herda o limite");
    } finally {
      await mine.client.close();
      await mine.server.close();
      await theirs.client.close();
      await theirs.server.close();
    }
  });
});

test("create_upload: a descrição manda usar curl.exe no Windows PowerShell", async () => {
  const { server, client } = await connect(USER);
  try {
    const { tools } = await client.listTools();
    const description = tools.find((tool) => tool.name === "create_upload")?.description ?? "";
    assert.match(description, /PowerShell/);
    assert.match(description, /curl\.exe/);
  } finally {
    await client.close();
    await server.close();
  }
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

// ---- Elementos pelo MCP: edição, exclusão e listagem, com o banco e os assets falsos ----

const uuidOf = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const IMG_A = uuidOf(1);
const IMG_B = uuidOf(2);

/** Liga só as ferramentas de elemento a um cliente, com o banco falso e, se houver, os assets falsos. */
async function withElementTools<T>(
  store: ElementStore,
  fn: (client: Client) => Promise<T>,
  loadAssetImages?: (userId: string, assetIds: readonly string[]) => Promise<AssetImagesOutcome>,
): Promise<T> {
  const server = new McpServer({ name: "boia-test", version: "0.0.0" });
  registerElementTools(server, { userId: USER }, { store, loadAssetImages });
  const client = new Client({ name: "boia-test-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    return await fn(client);
  } finally {
    await client.close();
    await server.close();
  }
}

/** Resposta de sucesso lida como JSON. */
function jsonOf(result: unknown): Record<string, unknown> {
  return JSON.parse(textOf(result)) as Record<string, unknown>;
}

test("update_element sem nenhum campo além de id: erro, sem nenhuma consulta", async () => {
  const fake = createFakeStore({ images: [makeImage(IMG_A, 0)] });
  await withElementTools(fake.store, async (client) => {
    const result = await client.callTool({ name: "update_element", arguments: { id: ELEMENT } });
    assert.equal(result.isError, true);
    assert.equal(textOf(result), "Informe pelo menos um campo além de id.");
  });
  assert.deepEqual(fake.calls, []);
});

test("update_element recusa campo desconhecido pelo schema, sem tocar no banco", async () => {
  const fake = createFakeStore();
  await withElementTools(fake.store, async (client) => {
    const failure = await failureOf(
      client.callTool({ name: "update_element", arguments: { id: ELEMENT, nome: "Bia" } }),
    );
    assert.notEqual(failure, null, "campo fora do contrato precisa ser recusado, não descartado");
    assert.match(failure ?? "", /nome/);
  });
  assert.deepEqual(fake.calls, []);
});

test("update_element: mais de 8 ids em imageIds é recusado pelo schema", async () => {
  const fake = createFakeStore();
  await withElementTools(fake.store, async (client) => {
    const ids = Array.from({ length: 9 }, (_, index) => uuidOf(index + 1));
    const failure = await failureOf(
      client.callTool({ name: "update_element", arguments: { id: ELEMENT, imageIds: ids } }),
    );
    assert.notEqual(failure, null);
  });
  assert.deepEqual(fake.calls, []);
});

test("update_element: id repetido em imageIds é erro e nada é gravado", async () => {
  const fake = createFakeStore({ images: [makeImage(IMG_A, 0), makeImage(IMG_B, 1)] });
  await withElementTools(fake.store, async (client) => {
    const result = await client.callTool({
      name: "update_element",
      arguments: { id: ELEMENT, imageIds: [IMG_A, IMG_A] },
    });
    assert.equal(result.isError, true);
    assert.equal(
      textOf(result),
      "imageIds deve listar só imagens atuais deste elemento, sem repetir ids.",
    );
  });
  assert.deepEqual(fake.methods(), ["findOwned", "listImages"]);
});

test("update_element: imagem de outro elemento em imageIds é erro, sem escrita", async () => {
  const fake = createFakeStore({
    images: [makeImage(IMG_A, 0), makeImage(IMG_B, 1, { element_id: OTHER_ELEMENT })],
  });
  await withElementTools(fake.store, async (client) => {
    const result = await client.callTool({
      name: "update_element",
      arguments: { id: ELEMENT, imageIds: [IMG_A, IMG_B] },
    });
    assert.equal(result.isError, true);
  });
  assert.deepEqual(fake.methods(), ["findOwned", "listImages"]);
});

test("update_element: identificador já usado devolve a mensagem da rota e não grava imagens", async () => {
  const fake = createFakeStore({
    images: [makeImage(IMG_A, 0)],
    updateOutcome: { kind: "handle-taken" },
  });
  await withElementTools(fake.store, async (client) => {
    const result = await client.callTool({
      name: "update_element",
      arguments: { id: ELEMENT, handle: "bia", imageIds: [IMG_A] },
    });
    assert.equal(result.isError, true);
    assert.equal(textOf(result), "Já existe um elemento com esse identificador.");
  });
  assert.deepEqual(fake.methods(), ["findOwned", "listImages", "updateRow"]);
  assert.equal(fake.state.images.length, 1);
});

test("update_element: troca de identificador traz warning com o antigo e o novo", async () => {
  const fake = createFakeStore({ images: [makeImage(IMG_A, 0)] });
  await withElementTools(fake.store, async (client) => {
    const result = await client.callTool({
      name: "update_element",
      arguments: { id: ELEMENT, handle: "bia" },
    });
    assert.notEqual(result.isError, true);
    const body = jsonOf(result) as { element: { handle: string }; warning?: string };
    assert.equal(body.element.handle, "bia");
    assert.match(body.warning ?? "", /@ana/);
    assert.match(body.warning ?? "", /@bia/);
  });
});

test("update_element sem troca de identificador: sem warning, e os campos pedidos mudam", async () => {
  const fake = createFakeStore({ images: [makeImage(IMG_A, 0)] });
  await withElementTools(fake.store, async (client) => {
    const result = await client.callTool({
      name: "update_element",
      arguments: { id: ELEMENT, name: "Bia", status: "aprovado" },
    });
    const body = jsonOf(result) as { element: { name: string; status: string } };
    assert.equal("warning" in body, false);
    assert.equal(body.element.name, "Bia");
    assert.equal(body.element.status, "aprovado");
  });
});

test("update_element de outro usuário: 'Elemento não encontrado.' e nenhuma escrita", async () => {
  const fake = createFakeStore({ rows: [makeElement({ owner_id: OTHER })] });
  await withElementTools(fake.store, async (client) => {
    const result = await client.callTool({
      name: "update_element",
      arguments: { id: ELEMENT, name: "Bia" },
    });
    assert.equal(result.isError, true);
    assert.equal(textOf(result), "Elemento não encontrado.");
  });
  assert.deepEqual(fake.methods(), ["findOwned"]);
});

test("update_element: addAssetIds além do limite de 8 é erro, sem ler os assets", async () => {
  const fake = createFakeStore({
    images: Array.from({ length: 8 }, (_, index) => makeImage(uuidOf(100 + index), index)),
  });
  let assetReads = 0;
  await withElementTools(
    fake.store,
    async (client) => {
      const result = await client.callTool({
        name: "update_element",
        arguments: { id: ELEMENT, addAssetIds: [IMG_A] },
      });
      assert.equal(result.isError, true);
      assert.equal(textOf(result), "Use no máximo 8 imagens.");
    },
    async () => {
      assetReads += 1;
      return { ok: false, message: ASSET_NOT_FOUND };
    },
  );
  assert.equal(assetReads, 0);
});

test("update_element: asset de outro usuário chega com a mensagem de referência, sem escrita", async () => {
  const fake = createFakeStore({ images: [makeImage(IMG_A, 0)] });
  await withElementTools(
    fake.store,
    async (client) => {
      const result = await client.callTool({
        name: "update_element",
        arguments: { id: ELEMENT, addAssetIds: [IMG_B] },
      });
      assert.equal(result.isError, true);
      assert.equal(textOf(result), ASSET_NOT_FOUND);
    },
    async () => ({ ok: false, message: ASSET_NOT_FOUND }),
  );
  assert.equal(fake.methods().includes("updateRow"), false);
});

test("delete_element com confirmHandle errado: erro e nada é excluído", async () => {
  const fake = createFakeStore({ images: [makeImage(IMG_A, 0)] });
  await withElementTools(fake.store, async (client) => {
    const result = await client.callTool({
      name: "delete_element",
      arguments: { id: ELEMENT, confirmHandle: "bia" },
    });
    assert.equal(result.isError, true);
    assert.match(textOf(result), /Nada foi excluído/);
  });
  assert.equal(fake.state.rows.length, 1);
  assert.equal(fake.methods().includes("deleteRow"), false);
  assert.deepEqual(fake.state.removedPaths, []);
});

test("delete_element com confirmHandle igual (com @) exclui e apaga os arquivos das imagens", async () => {
  const fake = createFakeStore({ images: [makeImage(IMG_A, 0)] });
  await withElementTools(fake.store, async (client) => {
    const result = await client.callTool({
      name: "delete_element",
      arguments: { id: ELEMENT, confirmHandle: "@ana" },
    });
    assert.notEqual(result.isError, true);
    assert.deepEqual(jsonOf(result), { ok: true, id: ELEMENT });
  });
  assert.equal(fake.state.rows.length, 0);
  assert.deepEqual(fake.state.removedPaths, [`${USER}/${ELEMENT}/${IMG_A}.png`]);
});

test("delete_element de outro usuário: 'Elemento não encontrado.' e nada apagado", async () => {
  const fake = createFakeStore({ rows: [makeElement({ owner_id: OTHER })] });
  await withElementTools(fake.store, async (client) => {
    const result = await client.callTool({
      name: "delete_element",
      arguments: { id: ELEMENT, confirmHandle: "ana" },
    });
    assert.equal(result.isError, true);
    assert.equal(textOf(result), "Elemento não encontrado.");
  });
  assert.equal(fake.state.rows.length, 1);
});

test("delete_element exige confirmHandle pelo schema, sem tocar no banco", async () => {
  const fake = createFakeStore();
  await withElementTools(fake.store, async (client) => {
    const failure = await failureOf(
      client.callTool({ name: "delete_element", arguments: { id: ELEMENT } }),
    );
    assert.notEqual(failure, null);
    assert.match(failure ?? "", /confirmHandle/);
  });
  assert.deepEqual(fake.calls, []);
});

test("list_elements: filtros, query e total pelo MCP; limit e offset paginam o que passou", async () => {
  const fake = createFakeStore({
    rows: [
      makeElement({ id: uuidOf(11), name: "Ana", handle: "ana", kind: "personagem", created_at: "2026-01-01T00:00:00.000Z" }),
      makeElement({ id: uuidOf(12), name: "Ana Beta", handle: "beta", kind: "personagem", created_at: "2026-02-01T00:00:00.000Z" }),
      makeElement({ id: uuidOf(13), name: "Caio", handle: "caio", kind: "personagem", created_at: "2026-03-01T00:00:00.000Z" }),
      makeElement({ id: uuidOf(14), name: "Praia Ana", handle: "praia", kind: "local", created_at: "2026-04-01T00:00:00.000Z" }),
    ],
  });
  await withElementTools(fake.store, async (client) => {
    const first = jsonOf(
      await client.callTool({
        name: "list_elements",
        arguments: { kind: "personagem", query: "ANA", limit: 1 },
      }),
    ) as { total: number; elements: Array<{ name: string }> };
    assert.equal(first.total, 2, "Ana e Ana Beta; Praia Ana é local");
    assert.deepEqual(first.elements.map((element) => element.name), ["Ana Beta"]);

    const second = jsonOf(
      await client.callTool({
        name: "list_elements",
        arguments: { kind: "personagem", query: "ANA", limit: 1, offset: 1 },
      }),
    ) as { total: number; elements: Array<{ name: string }> };
    assert.equal(second.total, 2);
    assert.deepEqual(second.elements.map((element) => element.name), ["Ana"]);
  });
});

test("list_elements: limit acima de 100 é recusado pelo schema; '%' é texto e não casa tudo", async () => {
  const fake = createFakeStore();
  await withElementTools(fake.store, async (client) => {
    const failure = await failureOf(client.callTool({ name: "list_elements", arguments: { limit: 101 } }));
    assert.notEqual(failure, null);

    const percent = jsonOf(await client.callTool({ name: "list_elements", arguments: { query: "%" } })) as {
      total: number;
    };
    assert.equal(percent.total, 0);
  });
});

test("list_elements: query com mais de 80 caracteres é recusada; 80 passa; @ inicial acha o elemento", async () => {
  const fake = createFakeStore();
  await withElementTools(fake.store, async (client) => {
    const failure = await failureOf(
      client.callTool({ name: "list_elements", arguments: { query: "a".repeat(81) } }),
    );
    assert.notEqual(failure, null, "81 caracteres precisa ser recusado pelo schema");

    const exactly = jsonOf(
      await client.callTool({ name: "list_elements", arguments: { query: "a".repeat(80) } }),
    ) as { total: number };
    assert.equal(exactly.total, 0, "80 caracteres é aceito (e não casa com 'Ana')");

    const withAt = jsonOf(
      await client.callTool({ name: "list_elements", arguments: { query: "@ana" } }),
    ) as { total: number; elements: Array<{ name: string }> };
    assert.equal(withAt.total, 1);
    assert.deepEqual(withAt.elements.map((element) => element.name), ["Ana"]);
  });
});
