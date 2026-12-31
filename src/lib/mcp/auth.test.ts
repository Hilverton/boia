import assert from "node:assert/strict";
import test from "node:test";

import {
  batchNotSupported,
  buildWwwAuthenticate,
  extractBearer,
  isJsonRpcBatch,
  jsonRpcError,
  methodNotAllowed,
  peekBody,
  resolveMcpUser,
} from "./auth.ts";

const MCP_URL = "https://boia.example/api/mcp";
const PING = '{"jsonrpc":"2.0","id":1,"method":"ping"}';

test("extractBearer: header ausente devolve null", () => {
  assert.equal(extractBearer(null), null);
});

test("extractBearer: header vazio devolve null", () => {
  assert.equal(extractBearer(""), null);
  assert.equal(extractBearer("   "), null);
});

test("extractBearer: aceita Bearer com token", () => {
  assert.equal(extractBearer("Bearer x"), "x");
  assert.equal(extractBearer("Bearer   x  "), "x");
});

test("extractBearer: esquema é case-insensitive", () => {
  assert.equal(extractBearer("bearer x"), "x");
  assert.equal(extractBearer("BEARER x"), "x");
});

test("extractBearer: esquema errado, sem token ou com mais de um valor devolve null", () => {
  assert.equal(extractBearer("Basic abc"), null);
  assert.equal(extractBearer("Bearer"), null);
  assert.equal(extractBearer("Bearer "), null);
  assert.equal(extractBearer("Bearer x y"), null);
  assert.equal(extractBearer("xBearer x"), null);
});

test("buildWwwAuthenticate: aponta o resource_metadata do origin informado", () => {
  assert.equal(
    buildWwwAuthenticate("https://boia.example"),
    'Bearer resource_metadata="https://boia.example/.well-known/oauth-protected-resource"',
  );
});

test("methodNotAllowed: 405 com Allow: POST, corpo JSON-RPC e sem WWW-Authenticate", async () => {
  const response = methodNotAllowed();
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "POST");
  assert.equal(response.headers.get("www-authenticate"), null);
  assert.match(response.headers.get("content-type") ?? "", /^application\/json/);
  assert.deepEqual(await response.json(), {
    jsonrpc: "2.0",
    error: { code: -32000, message: "Método não permitido." },
    id: null,
  });
});

test("jsonRpcError: status, headers extras e corpo JSON-RPC com id nulo", async () => {
  const response = jsonRpcError(429, "Muitas requisições.", { "Retry-After": "7" });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "7");
  assert.deepEqual(await response.json(), {
    jsonrpc: "2.0",
    error: { code: -32000, message: "Muitas requisições." },
    id: null,
  });
});

test("isJsonRpcBatch: array, array vazio e array precedido de espaços são lote", () => {
  assert.equal(isJsonRpcBatch(`[${PING}]`), true);
  assert.equal(isJsonRpcBatch("[]"), true);
  assert.equal(isJsonRpcBatch(` \n\t[${PING}]`), true);
});

test("isJsonRpcBatch: objeto JSON-RPC não é lote", () => {
  assert.equal(isJsonRpcBatch(PING), false);
});

test("isJsonRpcBatch: texto inválido ou primitivo não é rejeitado aqui (o transporte responde)", () => {
  assert.equal(isJsonRpcBatch("[{"), false);
  assert.equal(isJsonRpcBatch("not json"), false);
  assert.equal(isJsonRpcBatch('"texto"'), false);
  assert.equal(isJsonRpcBatch("null"), false);
  assert.equal(isJsonRpcBatch(""), false);
});

test("batchNotSupported: 400 com erro -32600 em JSON-RPC", async () => {
  const response = batchNotSupported();
  assert.equal(response.status, 400);
  assert.match(response.headers.get("content-type") ?? "", /^application\/json/);
  assert.deepEqual(await response.json(), {
    jsonrpc: "2.0",
    error: { code: -32600, message: "Lotes JSON-RPC não são suportados." },
    id: null,
  });
});

test("peekBody: devolve o texto e deixa o corpo do request original inteiro para o transporte", async () => {
  const request = new Request(MCP_URL, { method: "POST", body: PING });
  assert.equal(await peekBody(request, 1024), PING);
  assert.equal(await request.text(), PING);
});

test("peekBody: corpo acima do limite devolve null; no limite exato devolve o texto", async () => {
  assert.equal(await peekBody(new Request(MCP_URL, { method: "POST", body: "x".repeat(50) }), 10), null);
  assert.equal(await peekBody(new Request(MCP_URL, { method: "POST", body: "x".repeat(10) }), 10), "x".repeat(10));
});

test("peekBody: o limite conta bytes, não caracteres (ã ocupa 2 bytes)", async () => {
  const body = "ã".repeat(10);
  assert.equal(await peekBody(new Request(MCP_URL, { method: "POST", body }), 19), null);
  assert.equal(await peekBody(new Request(MCP_URL, { method: "POST", body }), 20), body);
});

test("peekBody: Content-Length declarado acima do limite devolve null sem ler o corpo", async () => {
  const request = new Request(MCP_URL, { method: "POST", headers: { "content-length": "999" }, body: PING });
  assert.equal(await peekBody(request, 10), null);
});

test("peekBody: sem corpo devolve null", async () => {
  assert.equal(await peekBody(new Request(MCP_URL, { method: "GET" }), 10), null);
});

test("resolveMcpUser: sem Authorization devolve null sem consultar o Supabase", async () => {
  const request = new Request("https://boia.example/api/mcp", { method: "POST" });
  assert.equal(await resolveMcpUser(request), null);
});

test("resolveMcpUser: esquema que não é Bearer devolve null sem consultar o Supabase", async () => {
  const request = new Request("https://boia.example/api/mcp", {
    method: "POST",
    headers: { Authorization: "Basic abc" },
  });
  assert.equal(await resolveMcpUser(request), null);
});
