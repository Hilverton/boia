import assert from "node:assert/strict";
import { test } from "node:test";

import type { ElementImageRow } from "../../elements.ts";

import { ASSET_NOT_FOUND, type AssetImagesOutcome } from "./element-assets.ts";
import {
  ELEMENT,
  OTHER,
  OTHER_ELEMENT,
  PNG_DATA_URL,
  USER,
  createFakeStore,
  makeElement,
  makeImage,
} from "./element-test-store.ts";
import type { ElementStore } from "./element-store.ts";
import {
  editElement,
  planKeptImages,
  type ElementEditDeps,
  type ElementEditInput,
} from "./element-update.ts";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const TTL = 90;

const NO_ASSETS = async (): Promise<AssetImagesOutcome> => {
  throw new Error("não deveria ler assets");
};

/** Assets lidos com sucesso: um ParsedDataUrl por id pedido, até `count`. */
function assetsOk(count: number) {
  return async (_userId: string, ids: readonly string[]): Promise<AssetImagesOutcome> => ({
    ok: true,
    images: ids.slice(0, count).map(() => ({
      mime: "image/png",
      ext: "png",
      bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    })),
  });
}

function depsFor(
  store: ElementStore,
  loadAssetImages: ElementEditDeps["loadAssetImages"] = NO_ASSETS,
): ElementEditDeps {
  return { store, loadAssetImages, ttlSeconds: TTL };
}

function imageIdsOf(outcome: Awaited<ReturnType<typeof editElement>>): string[] {
  assert.equal(outcome.ok, true, "a edição devia dar certo");
  return outcome.ok ? (outcome.element.images ?? []).map((image) => image.id) : [];
}

test("planKeptImages: sem keepIds mantém todas; com strict, id estranho ou repetido é null", () => {
  const images: ElementImageRow[] = [makeImage(A, 0), makeImage(B, 1)];

  assert.deepEqual(planKeptImages(images, undefined, true), { kept: images, removed: [] });
  assert.deepEqual(planKeptImages(images, [], true), { kept: [], removed: images });
  assert.equal(planKeptImages(images, [A, A], true), null, "repetido");
  assert.equal(planKeptImages(images, [D], true), null, "fora do elemento");

  const lenient = planKeptImages(images, [D, B, B, A], false);
  assert.deepEqual(lenient?.kept.map((image) => image.id), [B, A], "web ignora o que sobra");
  assert.deepEqual(lenient?.removed, []);
});

test("elemento de outro usuário ou inexistente: 'not-found' e nenhuma escrita", async () => {
  for (const rows of [[makeElement({ owner_id: OTHER })], []]) {
    const { store, methods, calls } = createFakeStore({ rows, images: [makeImage(A, 0)] });
    const outcome = await editElement(depsFor(store), USER, { id: ELEMENT, name: "Bia" });
    assert.deepEqual(outcome, { ok: false, error: { code: "not-found" } });
    assert.deepEqual(methods(), ["findOwned"]);
    assert.deepEqual(calls[0]?.args, [USER, ELEMENT], "a busca usa o userId do contexto");
  }
});

test("imageIds (MCP): id de fora do elemento, mesmo de outro elemento, é erro e nada é escrito", async () => {
  const { store, methods } = createFakeStore({
    images: [makeImage(A, 0), makeImage(B, 1, { element_id: OTHER_ELEMENT })],
  });
  const strict: ElementEditInput = { id: ELEMENT, keepImageIds: [A, B], strictImageIds: true };
  const outcome = await editElement(depsFor(store), USER, strict);
  assert.deepEqual(outcome, { ok: false, error: { code: "image-ids" } });
  assert.deepEqual(methods(), ["findOwned", "listImages"]);

  const unknown = await editElement(depsFor(store), USER, {
    id: ELEMENT,
    keepImageIds: [A, D],
    strictImageIds: true,
  });
  assert.deepEqual(unknown, { ok: false, error: { code: "image-ids" } });
});

test("imageIds (MCP): id repetido é erro e nada é escrito", async () => {
  const { store, methods } = createFakeStore({ images: [makeImage(A, 0), makeImage(B, 1)] });
  const outcome = await editElement(depsFor(store), USER, {
    id: ELEMENT,
    keepImageIds: [A, A],
    strictImageIds: true,
  });
  assert.deepEqual(outcome, { ok: false, error: { code: "image-ids" } });
  assert.deepEqual(methods(), ["findOwned", "listImages"]);
});

test("rota web: id estranho e repetido em keepImageIds são ignorados, na ordem pedida", async () => {
  const { store, calls, state } = createFakeStore({
    images: [makeImage(A, 0), makeImage(B, 1), makeImage(C, 2)],
  });
  const outcome = await editElement(depsFor(store), USER, {
    id: ELEMENT,
    keepImageIds: [C, D, C, A],
  });
  assert.deepEqual(imageIdsOf(outcome), [C, A]);
  assert.deepEqual(
    calls.find((call) => call.method === "deleteImages")?.args,
    [ELEMENT, [B]],
    "só a imagem que não ficou é apagada",
  );
  assert.deepEqual(state.removedPaths, [`${USER}/${ELEMENT}/${B}.png`]);
});

test("imageIds []: remove todas, apaga os objetos e o elemento fica sem capa", async () => {
  const { store, calls, state } = createFakeStore({
    images: [makeImage(A, 0), makeImage(B, 1)],
  });
  const outcome = await editElement(depsFor(store), USER, {
    id: ELEMENT,
    keepImageIds: [],
    strictImageIds: true,
  });
  assert.deepEqual(imageIdsOf(outcome), []);
  assert.deepEqual(calls.find((call) => call.method === "deleteImages")?.args, [ELEMENT, [A, B]]);
  assert.equal(calls.some((call) => call.method === "setCover"), false);
  assert.deepEqual(state.removedPaths, [`${USER}/${ELEMENT}/${A}.png`, `${USER}/${ELEMENT}/${B}.png`]);
});

test("imageIds omitido: mantém todas na ordem atual e não apaga nada", async () => {
  const { store, calls, state } = createFakeStore({ images: [makeImage(A, 0), makeImage(B, 1)] });
  const outcome = await editElement(depsFor(store), USER, { id: ELEMENT, name: "Bia" });
  assert.deepEqual(imageIdsOf(outcome), [A, B]);
  assert.equal(calls.some((call) => call.method === "deleteImages"), false);
  assert.deepEqual(state.removedPaths, []);
});

test("limite de 8: 5 mantidas + 4 de assets (9) é erro, sem ler assets nem escrever", async () => {
  const { store, methods } = createFakeStore({
    images: [0, 1, 2, 3, 4].map((index) => makeImage(`img-${index}`, index)),
  });
  let assetReads = 0;
  const outcome = await editElement(
    depsFor(store, async (userId, ids) => {
      assetReads += 1;
      return assetsOk(ids.length)(userId, ids);
    }),
    USER,
    { id: ELEMENT, addAssetIds: [A, B, C, D] },
  );
  assert.deepEqual(outcome, { ok: false, error: { code: "max-images" } });
  assert.equal(assetReads, 0);
  assert.deepEqual(methods(), ["findOwned", "listImages"]);
});

test("limite de 8: exatamente 8 no total passa", async () => {
  const { store, state } = createFakeStore({
    images: [0, 1, 2].map((index) => makeImage(`img-${index}`, index)),
  });
  const outcome = await editElement(depsFor(store, assetsOk(5)), USER, {
    id: ELEMENT,
    addAssetIds: [A, B, C, D, A],
  });
  assert.equal(outcome.ok, true);
  assert.equal(state.images.length, 8);
  assert.equal(outcome.ok && outcome.element.images?.length, 8);
});

test("capa: a primeira da lista final; assets entram depois das imagens mantidas", async () => {
  const { store, calls, state } = createFakeStore({
    images: [makeImage(A, 0), makeImage(B, 1)],
  });
  const outcome = await editElement(depsFor(store, assetsOk(1)), USER, {
    id: ELEMENT,
    keepImageIds: [B],
    addAssetIds: [C],
  });
  assert.equal(outcome.ok, true);
  assert.deepEqual(calls.find((call) => call.method === "setCover")?.args, [ELEMENT, B]);
  const ids = imageIdsOf(outcome);
  assert.equal(ids.length, 2);
  assert.equal(ids[0], B, "a mantida fica na frente");
  assert.equal(state.images.filter((image) => image.is_cover).map((image) => image.id)[0], B);
});

test("handle repetido: 'handle-taken' e nenhuma escrita em imagens", async () => {
  const { store, methods, state } = createFakeStore({
    images: [makeImage(A, 0)],
    updateOutcome: { kind: "handle-taken" },
  });
  const outcome = await editElement(depsFor(store), USER, {
    id: ELEMENT,
    handle: "bia",
    images: [PNG_DATA_URL],
  });
  assert.deepEqual(outcome, { ok: false, error: { code: "handle-taken" } });
  assert.deepEqual(methods(), ["findOwned", "listImages", "updateRow"]);
  assert.deepEqual(state.images.map((image) => image.id), [A]);
});

test("handle inválido: 'invalid-handle' antes de qualquer escrita", async () => {
  const { store, methods } = createFakeStore();
  const outcome = await editElement(depsFor(store), USER, { id: ELEMENT, handle: "ana x" });
  assert.deepEqual(outcome, { ok: false, error: { code: "invalid-handle" } });
  assert.deepEqual(methods(), ["findOwned", "listImages"]);
});

test("troca de identificador: aviso só quando muda de fato (comparação exata)", async () => {
  const cases: Array<[string | undefined, boolean]> = [
    ["bia", true],
    ["Ana", true],
    ["ana", false],
    [undefined, false],
  ];
  for (const [handle, changed] of cases) {
    const { store } = createFakeStore();
    const outcome = await editElement(depsFor(store), USER, { id: ELEMENT, handle });
    assert.equal(outcome.ok, true);
    if (!outcome.ok) continue;
    assert.equal(outcome.handleChanged, changed, `handle ${handle ?? "(omitido)"}`);
    assert.equal(outcome.previousHandle, "ana");
    if (handle !== undefined) {
      assert.equal(outcome.element.handle, handle);
      assert.equal(outcome.element.triggerTag, `@${handle}`);
    }
  }
});

test("imagem inválida em data URL: 'invalid-image' e nada é escrito", async () => {
  const { store, methods } = createFakeStore({ images: [makeImage(A, 0)] });
  const outcome = await editElement(depsFor(store), USER, {
    id: ELEMENT,
    images: ["data:image/gif;base64,AAAA"],
  });
  assert.deepEqual(outcome, { ok: false, error: { code: "invalid-image" } });
  assert.deepEqual(methods(), ["findOwned", "listImages"]);
});

test("asset (MCP): mensagem da leitura chega como 'asset', sem escrita", async () => {
  const { store, methods } = createFakeStore({ images: [makeImage(A, 0)] });
  const seen: Array<readonly string[]> = [];
  const outcome = await editElement(
    depsFor(store, async (userId, ids) => {
      seen.push(ids);
      assert.equal(userId, USER);
      return { ok: false, message: ASSET_NOT_FOUND };
    }),
    USER,
    { id: ELEMENT, addAssetIds: [C] },
  );
  assert.deepEqual(outcome, { ok: false, error: { code: "asset", message: ASSET_NOT_FOUND } });
  assert.deepEqual(seen, [[C]]);
  assert.deepEqual(methods(), ["findOwned", "listImages"]);
});

test("asset (MCP): falha de IO na leitura vira 'asset-read', sem escrita", async () => {
  const { store, methods } = createFakeStore({ images: [makeImage(A, 0)] });
  const outcome = await editElement(
    depsFor(store, async () => {
      throw new Error("storage fora");
    }),
    USER,
    { id: ELEMENT, addAssetIds: [C] },
  );
  assert.deepEqual(outcome, { ok: false, error: { code: "asset-read" } });
  assert.deepEqual(methods(), ["findOwned", "listImages"]);
});

test("falha ao ler as imagens atuais ou ao gravar a linha: 'failed' sem escrita em imagens", async () => {
  const listFails = createFakeStore({ images: [makeImage(A, 0)], fail: ["listImages"] });
  assert.deepEqual(await editElement(depsFor(listFails.store), USER, { id: ELEMENT }), {
    ok: false,
    error: { code: "failed" },
  });
  assert.deepEqual(listFails.methods(), ["findOwned", "listImages"]);

  const rowFails = createFakeStore({ images: [makeImage(A, 0)], fail: ["updateRow"] });
  assert.deepEqual(
    await editElement(depsFor(rowFails.store), USER, { id: ELEMENT, images: [PNG_DATA_URL] }),
    { ok: false, error: { code: "failed" } },
  );
  assert.deepEqual(rowFails.methods(), ["findOwned", "listImages", "updateRow"]);
});

test("ordem das escritas: linha, envio, capas, ordem, capa, apagar, objetos, releitura e assinatura", async () => {
  const { store, methods, calls, state } = createFakeStore({
    images: [makeImage(A, 0), makeImage(B, 1), makeImage(C, 2)],
  });
  const outcome = await editElement(depsFor(store), USER, {
    id: ELEMENT,
    keepImageIds: [C, A],
    images: [PNG_DATA_URL],
  });
  assert.deepEqual(methods(), [
    "findOwned",
    "listImages",
    "updateRow",
    "uploadImages",
    "insertImages",
    "resetCovers",
    "setSortOrder",
    "setSortOrder",
    "setCover",
    "deleteImages",
    "removeObjects",
    "listImages",
    "signPaths",
  ]);
  assert.equal(calls.find((call) => call.method === "signPaths")?.args[2], TTL, "usa o ttl das dependências");
  assert.deepEqual(state.removedPaths, [`${USER}/${ELEMENT}/${B}.png`]);
  assert.equal(outcome.ok && outcome.element.images?.length, 3);
  assert.equal(outcome.ok && outcome.element.images?.[0]?.id, C, "a primeira mantida é a capa");
});

test("falha depois do envio: linhas e objetos novos saem; a linha já gravada fica (igual à rota)", async () => {
  const { store, methods, state } = createFakeStore({
    images: [makeImage(A, 0)],
    fail: ["insertImages"],
  });
  const outcome = await editElement(depsFor(store), USER, {
    id: ELEMENT,
    name: "Bia",
    images: [PNG_DATA_URL],
  });
  assert.deepEqual(outcome, { ok: false, error: { code: "failed" } });
  assert.deepEqual(methods(), [
    "findOwned",
    "listImages",
    "updateRow",
    "uploadImages",
    "insertImages",
    "deleteImageRowsByPaths",
    "removeObjects",
  ]);
  assert.deepEqual(state.removedPaths, [`${USER}/${ELEMENT}/up-0.png`]);
  assert.equal(state.rows[0]?.name, "Bia", "a linha foi gravada antes das imagens");
});

test("falha ao remover objetos antigos: a edição falha e a limpeza das imagens novas é tentada", async () => {
  // `removeObjects` falha em todas as chamadas: a da remoção e a da limpeza. A limpeza não pode
  // derrubar a resposta: quem chama recebe 'failed' e as linhas novas são apagadas antes.
  const { store, methods, state } = createFakeStore({
    images: [makeImage(A, 0)],
    fail: ["removeObjects"],
  });
  const outcome = await editElement(depsFor(store), USER, {
    id: ELEMENT,
    keepImageIds: [],
    images: [PNG_DATA_URL],
  });
  assert.deepEqual(outcome, { ok: false, error: { code: "failed" } });
  assert.deepEqual(methods().slice(-4), [
    "deleteImages",
    "removeObjects",
    "deleteImageRowsByPaths",
    "removeObjects",
  ]);
  assert.deepEqual(state.removedPaths, [], "as duas chamadas de remoção falharam antes de registrar");
});

test("description null limpa o campo; sem description o campo não vai à escrita", async () => {
  const { store, calls } = createFakeStore({ rows: [makeElement({ description: "antiga" })] });
  const outcome = await editElement(depsFor(store), USER, { id: ELEMENT, description: null });
  const patch = calls.find((call) => call.method === "updateRow")?.args[2] as Record<string, unknown>;
  assert.equal("description" in patch, true);
  assert.equal(patch.description, null);
  assert.equal(outcome.ok && outcome.element.description, undefined);

  const untouched = createFakeStore({ rows: [makeElement({ description: "antiga" })] });
  await editElement(depsFor(untouched.store), USER, { id: ELEMENT, name: "Bia" });
  const patch2 = untouched.calls.find((call) => call.method === "updateRow")?.args[2] as Record<string, unknown>;
  assert.equal("description" in patch2, false);
});
