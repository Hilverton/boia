import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canMoveInto,
  GENERATION_NOT_FOUND_MESSAGE,
  MISSING_FIELDS_MESSAGE,
  PROJECT_NOT_FOUND_MESSAGE,
  updateAssets,
  type AssetPatch,
  type AssetUpdateStore,
  type ProjectRow,
} from "./asset-update.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const PROJECT = "33333333-3333-4333-8333-333333333333";
const G1 = "44444444-4444-4444-8444-444444444444";
const G2 = "55555555-5555-4555-8555-555555555555";

type UpdateCall = { ids: readonly string[]; userId: string; patch: AssetPatch; visibleOnly: boolean };

/**
 * Banco falso. `project` é o que `findProject` devolve; `updatedIds` é o que a escrita diz ter
 * atualizado (por padrão, todos os ids pedidos). Cada chamada fica registrada.
 */
function fakeStore(options: {
  project?: ProjectRow | null;
  updatedIds?: readonly string[];
  findError?: Error;
}) {
  const findCalls: string[] = [];
  const updateCalls: UpdateCall[] = [];
  const store: AssetUpdateStore = {
    async findProject(projectId) {
      findCalls.push(projectId);
      if (options.findError) throw options.findError;
      return options.project ?? null;
    },
    async updateGenerations(input) {
      updateCalls.push({ ...input, ids: [...input.ids], patch: { ...input.patch } });
      return options.updatedIds ? [...options.updatedIds] : [...input.ids];
    },
  };
  return { store, findCalls, updateCalls };
}

const OWN_VISIBLE: ProjectRow = { owner_id: USER, hidden: false };

test("canMoveInto: só projeto do próprio usuário e não oculto", () => {
  assert.equal(canMoveInto(OWN_VISIBLE, USER), true);
  assert.equal(canMoveInto({ owner_id: OTHER, hidden: false }, USER), false, "de outro usuário");
  assert.equal(canMoveInto({ owner_id: USER, hidden: true }, USER), false, "oculto");
  assert.equal(canMoveInto(null, USER), false, "inexistente");
});

test("update_assets sem isFavorite nem projectId: erro e nenhuma consulta ou escrita", async () => {
  const { store, findCalls, updateCalls } = fakeStore({ project: OWN_VISIBLE });
  const outcome = await updateAssets(store, { userId: USER, ids: [G1] });
  assert.deepEqual(outcome, { ok: false, message: MISSING_FIELDS_MESSAGE });
  assert.deepEqual(findCalls, []);
  assert.deepEqual(updateCalls, []);
});

test("destino de outro usuário: 'Projeto não encontrado.' e nenhuma escrita", async () => {
  const { store, findCalls, updateCalls } = fakeStore({
    project: { owner_id: OTHER, hidden: false },
  });
  const outcome = await updateAssets(store, { userId: USER, ids: [G1], projectId: PROJECT });
  assert.deepEqual(outcome, { ok: false, message: PROJECT_NOT_FOUND_MESSAGE });
  assert.deepEqual(findCalls, [PROJECT]);
  assert.deepEqual(updateCalls, [], "nada pode ser escrito em destino de outro usuário");
});

test("destino oculto ou inexistente: mesma mensagem, nenhuma escrita", async () => {
  for (const project of [{ owner_id: USER, hidden: true }, null]) {
    const { store, updateCalls } = fakeStore({ project });
    const outcome = await updateAssets(store, { userId: USER, ids: [G1], projectId: PROJECT });
    assert.deepEqual(outcome, { ok: false, message: PROJECT_NOT_FOUND_MESSAGE });
    assert.deepEqual(updateCalls, []);
  }
});

test("favoritar e mover juntos: uma única escrita com os dois campos, só gerações visíveis", async () => {
  const { store, updateCalls } = fakeStore({ project: OWN_VISIBLE });
  const outcome = await updateAssets(store, {
    userId: USER,
    ids: [G1, G2],
    isFavorite: true,
    projectId: PROJECT,
  });
  assert.equal(updateCalls.length, 1, "uma única atualização");
  assert.deepEqual(updateCalls[0], {
    ids: [G1, G2],
    userId: USER,
    patch: { isFavorite: true, projectId: PROJECT },
    visibleOnly: true,
  });
  assert.deepEqual(outcome, {
    ok: true,
    result: { updated: [G1, G2], notFound: [], isFavorite: true, projectId: PROJECT },
  });
});

test("só favoritar: sem consulta ao projeto e sem filtro de ocultas", async () => {
  const { store, findCalls, updateCalls } = fakeStore({});
  const outcome = await updateAssets(store, { userId: USER, ids: [G1], isFavorite: false });
  assert.deepEqual(findCalls, []);
  assert.deepEqual(updateCalls[0]?.patch, { isFavorite: false });
  assert.equal(updateCalls[0]?.visibleOnly, false);
  assert.deepEqual(outcome, { ok: true, result: { updated: [G1], notFound: [], isFavorite: false } });
});

test("só mover: o patch leva só projectId e a consulta confere o destino", async () => {
  const { store, findCalls, updateCalls } = fakeStore({ project: OWN_VISIBLE });
  const outcome = await updateAssets(store, { userId: USER, ids: [G1], projectId: PROJECT });
  assert.deepEqual(findCalls, [PROJECT]);
  assert.deepEqual(updateCalls[0]?.patch, { projectId: PROJECT });
  assert.equal(updateCalls[0]?.visibleOnly, true);
  assert.deepEqual(outcome, { ok: true, result: { updated: [G1], notFound: [], projectId: PROJECT } });
});

test("ids repetidos viram um; ids que não atualizaram voltam em notFound", async () => {
  const { store, updateCalls } = fakeStore({ project: OWN_VISIBLE, updatedIds: [G1] });
  const outcome = await updateAssets(store, {
    userId: USER,
    ids: [G1, G1, G2],
    projectId: PROJECT,
  });
  assert.deepEqual(updateCalls[0]?.ids, [G1, G2]);
  assert.deepEqual(outcome, {
    ok: true,
    result: { updated: [G1], notFound: [G2], projectId: PROJECT },
  });
});

test("nenhuma geração atualizada: 'Geração não encontrada.'", async () => {
  const { store } = fakeStore({ project: OWN_VISIBLE, updatedIds: [] });
  const outcome = await updateAssets(store, { userId: USER, ids: [G1], projectId: PROJECT });
  assert.deepEqual(outcome, { ok: false, message: GENERATION_NOT_FOUND_MESSAGE });
});

test("falha ao consultar o projeto propaga e não escreve", async () => {
  const { store, updateCalls } = fakeStore({ findError: new Error("banco fora") });
  await assert.rejects(
    updateAssets(store, { userId: USER, ids: [G1], projectId: PROJECT }),
    /banco fora/,
  );
  assert.deepEqual(updateCalls, []);
});
