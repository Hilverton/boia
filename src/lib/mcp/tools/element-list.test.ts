import assert from "node:assert/strict";
import { test } from "node:test";

import type { ElementRow } from "../../elements.ts";

import {
  listElementPage,
  matchesElementQuery,
  normalizeElementQuery,
  readAllInBlocks,
} from "./element-list.ts";
import { OTHER, USER, createFakeStore, makeElement, makeImage } from "./element-test-store.ts";

const TTL = 45;
const PAGE = { limit: 50, offset: 0 };

function row(id: string, overrides: Partial<ElementRow>): ElementRow {
  return makeElement({ id, owner_id: USER, ...overrides });
}

const ANA = row("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", {
  name: "Ana Souza",
  handle: "ana",
  kind: "personagem",
  status: "aprovado",
  created_at: "2026-03-01T00:00:00.000Z",
});
const BIA = row("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", {
  name: "Praia",
  handle: "bia-praia",
  kind: "local",
  status: "Sem status",
  created_at: "2026-02-01T00:00:00.000Z",
});
const CAIO = row("cccccccc-cccc-4ccc-8ccc-cccccccccccc", {
  name: "Caio",
  handle: "caio",
  kind: "personagem",
  status: "Sem status",
  created_at: "2026-01-01T00:00:00.000Z",
});
const FOREIGN = row("dddddddd-dddd-4ddd-8ddd-dddddddddddd", {
  owner_id: OTHER,
  name: "Ana de outro",
  handle: "ana-outra",
  created_at: "2026-04-01T00:00:00.000Z",
});

function seeded() {
  return createFakeStore({
    rows: [CAIO, FOREIGN, ANA, BIA],
    images: [
      makeImage("img-ana", 0, { element_id: ANA.id }),
      makeImage("img-bia", 0, { element_id: BIA.id }),
      makeImage("img-caio", 0, { element_id: CAIO.id }),
    ],
  });
}

test("sem filtro: mais novo primeiro, total de todos do dono, dono de fora nunca entra", async () => {
  const { store } = seeded();
  const page = await listElementPage({ store, ttlSeconds: TTL }, USER, {}, { limit: 2, offset: 1 });
  assert.equal(page.total, 3, "três elementos do dono, sem o de outro");
  assert.deepEqual(page.elements.map((element) => element.name), ["Praia", "Caio"]);
});

test("kind e status vão ao banco como igualdade, sem texto de busca", async () => {
  const { store, calls } = seeded();
  const page = await listElementPage(
    { store, ttlSeconds: TTL },
    USER,
    { kind: "personagem", status: "Sem status" },
    PAGE,
  );
  assert.deepEqual(calls.find((call) => call.method === "listOwned")?.args, [
    USER,
    { kind: "personagem", status: "Sem status" },
  ]);
  assert.deepEqual(page.elements.map((element) => element.name), ["Caio"]);
  assert.equal(page.total, 1);
});

test("query: contém no nome ou no identificador, sem diferenciar maiúsculas", async () => {
  const { store } = seeded();
  const byName = await listElementPage({ store, ttlSeconds: TTL }, USER, { query: "SOUZA" }, PAGE);
  assert.deepEqual(byName.elements.map((element) => element.name), ["Ana Souza"]);

  const byHandle = await listElementPage({ store, ttlSeconds: TTL }, USER, { query: "bia-" }, PAGE);
  assert.deepEqual(byHandle.elements.map((element) => element.name), ["Praia"]);
  assert.equal(byHandle.total, 1);
});

test("query é texto literal: %, _ e * não viram curinga", () => {
  const ana = { name: "Ana", handle: "ana" };
  for (const literal of ["%", "_", "*", "a%", "a_", "a*", "\\"]) {
    assert.equal(matchesElementQuery(ana, literal), false, `"${literal}" não casa com "Ana"`);
  }
  assert.equal(matchesElementQuery(ana, "a"), true);
  assert.equal(matchesElementQuery(ana, "   "), true, "espaço sozinho não filtra");
  assert.equal(matchesElementQuery(ana, undefined), true);
});

test("total conta depois dos filtros; a página só sai do que passou", async () => {
  const { store } = seeded();
  const page = await listElementPage(
    { store, ttlSeconds: TTL },
    USER,
    { kind: "personagem" },
    { limit: 1, offset: 0 },
  );
  assert.equal(page.total, 2, "Ana e Caio");
  assert.equal(page.elements.length, 1);
  assert.equal(page.elements[0]?.name, "Ana Souza");
});

test("offset além do fim: lista vazia com o total, sem buscar imagens nem assinar", async () => {
  const { store, methods } = seeded();
  const page = await listElementPage({ store, ttlSeconds: TTL }, USER, {}, { limit: 10, offset: 10 });
  assert.deepEqual(page, { elements: [], total: 3 });
  assert.deepEqual(methods(), ["listOwned"]);
});

test("só a página é assinada, com o ttl recebido; cada elemento leva a capa dele", async () => {
  const { store, calls } = seeded();
  const page = await listElementPage({ store, ttlSeconds: TTL }, USER, {}, { limit: 1, offset: 1 });
  assert.deepEqual(page.elements.map((element) => element.name), ["Praia"]);
  const listed = calls.filter((call) => call.method === "listImages").at(-1)?.args[0];
  assert.deepEqual(listed, [BIA.id], "só os ids da página");
  const signed = calls.find((call) => call.method === "signPaths");
  assert.equal(signed?.args[2], TTL);
  assert.equal(
    page.elements[0]?.avatarUrl,
    `https://signed.test/${USER}/${BIA.id}/img-bia.png?ttl=${TTL}`,
    "a capa é a imagem do próprio elemento",
  );
});

test("query: um @ inicial é ignorado; @ sozinho não filtra; só um @ é tirado", () => {
  const ana = { name: "Ana", handle: "ana" };
  assert.equal(matchesElementQuery(ana, "@ana"), true);
  assert.equal(matchesElementQuery(ana, "  @ANA  "), true);
  assert.equal(matchesElementQuery(ana, "@"), true, "@ sozinho vira vazio e não filtra");
  assert.equal(matchesElementQuery(ana, "@@ana"), false, "só o primeiro @ é ignorado");
  assert.equal(normalizeElementQuery("@ Ana "), "ana");
});

test("readAllInBlocks: teto menor que o bloco não encerra; só um bloco vazio encerra", async () => {
  const data = Array.from({ length: 1234 }, (_, index) => index);
  const requested: Array<[number, number]> = [];
  const all = await readAllInBlocks(async (from, to) => {
    requested.push([from, to]);
    return data.slice(from, Math.min(to + 1, from + 100));
  }, 1000);
  assert.deepEqual(all, data, "nenhuma linha se perde e a ordem fica");
  assert.equal(requested.length, 14, "12 blocos cheios, um com 34 linhas e um vazio");
  assert.deepEqual(requested.at(-1), [1234, 2233], "o último pedido começa depois da última linha");
});

test("readAllInBlocks: resposta com mais linhas que o pedido é recusada inteira", async () => {
  await assert.rejects(readAllInBlocks(async () => [1, 2, 3], 2), /mais linhas que o pedido/);
});

test("readAllInBlocks: erro de busca no meio propaga, sem devolver resultado parcial", async () => {
  let calls = 0;
  await assert.rejects(
    readAllInBlocks(async (from) => {
      calls += 1;
      if (calls === 2) throw new Error("conexão caiu");
      return [from];
    }, 1),
    /conexão caiu/,
  );
});

test("readAllInBlocks: sem linhas faz uma chamada e devolve vazio; tamanho inválido é RangeError", async () => {
  let calls = 0;
  assert.deepEqual(
    await readAllInBlocks(async () => {
      calls += 1;
      return [];
    }),
    [],
  );
  assert.equal(calls, 1);
  for (const size of [0, 1.5, -1]) {
    await assert.rejects(readAllInBlocks(async () => [], size), RangeError);
  }
});

/** `count` elementos do dono; o índice 0 é o mais novo e o último é o mais antigo. */
function manyRows(count: number, nameOf: (index: number) => string): ElementRow[] {
  return Array.from({ length: count }, (_, index) =>
    makeElement({
      id: `el-${String(index).padStart(5, "0")}`,
      name: nameOf(index),
      handle: `h${index}`,
      created_at: new Date(Date.UTC(2026, 0, 1) + (count - index) * 60_000).toISOString(),
    }),
  );
}

test("mais linhas que o teto (1000): total exato, e o mais antigo aparece pela busca", async () => {
  // 1200 elementos; os três mais antigos (índices 1197 a 1199) ficam depois do teto da primeira leitura.
  const fake = createFakeStore({
    rows: manyRows(1200, (index) => (index >= 1197 ? `Antiga ${index}` : `Item ${index}`)),
  });
  const everything = await listElementPage({ store: fake.store, ttlSeconds: TTL }, USER, {}, { limit: 50, offset: 0 });
  assert.equal(everything.total, 1200);
  assert.deepEqual(
    fake.state.blockCalls,
    [
      [0, 999],
      [1000, 1999],
      [1200, 2199],
    ],
    "dois blocos cheios pelo teto (1000 + 200) e um vazio que encerra",
  );

  const byQuery = await listElementPage(
    { store: fake.store, ttlSeconds: TTL },
    USER,
    { query: "antiga" },
    { limit: 50, offset: 0 },
  );
  assert.equal(byQuery.total, 3);
  assert.deepEqual(byQuery.elements.map((element) => element.name).sort(), [
    "Antiga 1197",
    "Antiga 1198",
    "Antiga 1199",
  ]);
});

test("mais linhas que o teto: a página em offset 1000 traz os itens 1000 a 1049", async () => {
  const fake = createFakeStore({ rows: manyRows(1200, (index) => `Item ${index}`) });
  const page = await listElementPage({ store: fake.store, ttlSeconds: TTL }, USER, {}, { limit: 50, offset: 1000 });
  assert.equal(page.total, 1200);
  assert.deepEqual(
    page.elements.map((element) => element.name),
    Array.from({ length: 50 }, (_, offset) => `Item ${1000 + offset}`),
  );
});

test("teto de 300 por resposta: o total continua exato e a leitura termina no bloco vazio", async () => {
  // 'item 11' casa com 11, 110 a 119 e 1100 a 1199: são 111 elementos.
  const fake = createFakeStore({ rows: manyRows(1200, (index) => `Item ${index}`), maxRows: 300 });
  const page = await listElementPage(
    { store: fake.store, ttlSeconds: TTL },
    USER,
    { query: "item 11" },
    { limit: 1, offset: 0 },
  );
  assert.equal(page.total, 111);
  assert.equal(page.elements.length, 1);
  assert.equal(fake.state.blockCalls.at(-1)?.[0], 1200, "o último bloco começou depois da última linha");
});
