import assert from "node:assert/strict";
import { test } from "node:test";

import { confirmsHandle, deleteElement } from "./element-delete.ts";
import { ELEMENT, OTHER, USER, createFakeStore, makeElement, makeImage } from "./element-test-store.ts";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function withImages() {
  return createFakeStore({ images: [makeImage(A, 0), makeImage(B, 1)] });
}

test("confirmsHandle: com ou sem @, exato; maiúsculas, espaços e @ duplo não conferem", () => {
  assert.equal(confirmsHandle("ana", "ana"), true);
  assert.equal(confirmsHandle("ana", "@ana"), true);
  assert.equal(confirmsHandle("ana", "Ana"), false, "caixa conta");
  assert.equal(confirmsHandle("ana", "@@ana"), false);
  assert.equal(confirmsHandle("ana", " ana"), false, "espaço conta");
  assert.equal(confirmsHandle("ana", ""), false);
});

test("confirmHandle errado não exclui: 'confirm-mismatch' e nada é apagado", async () => {
  for (const typed of ["bia", "Ana", "@@ana", ""]) {
    const { store, methods, state } = withImages();
    const outcome = await deleteElement({ store }, USER, ELEMENT, typed);
    assert.deepEqual(outcome, { ok: false, error: { code: "confirm-mismatch" } }, typed);
    assert.deepEqual(methods(), ["findOwned"], `${typed}: nada depois da conferência`);
    assert.equal(state.rows.length, 1, "o elemento continua");
    assert.deepEqual(state.removedPaths, []);
  }
});

test("confirmHandle exato, com ou sem @, exclui o elemento", async () => {
  for (const typed of ["ana", "@ana"]) {
    const { store, state } = withImages();
    const outcome = await deleteElement({ store }, USER, ELEMENT, typed);
    assert.deepEqual(outcome, { ok: true, id: ELEMENT });
    assert.equal(state.rows.length, 0);
  }
});

test("elemento de outro usuário ou inexistente: 'not-found' e nada é apagado", async () => {
  for (const rows of [[makeElement({ owner_id: OTHER })], []]) {
    const { store, methods, state } = createFakeStore({ rows, images: [makeImage(A, 0)] });
    const outcome = await deleteElement({ store }, USER, ELEMENT, "ana");
    assert.deepEqual(outcome, { ok: false, error: { code: "not-found" } });
    assert.deepEqual(methods(), ["findOwned"]);
    assert.equal(state.rows.length, rows.length, "a linha de outro dono fica");
    assert.deepEqual(state.removedPaths, []);
  }
});

test("ordem: busca, lista as imagens, apaga a linha e só depois remove os objetos", async () => {
  const { store, methods, calls, state } = withImages();
  const outcome = await deleteElement({ store }, USER, ELEMENT, "ana");
  assert.equal(outcome.ok, true);
  assert.deepEqual(methods(), ["findOwned", "listImages", "deleteRow", "removeObjects"]);
  assert.deepEqual(calls.find((call) => call.method === "removeObjects")?.args, [
    USER,
    [`${USER}/${ELEMENT}/${A}.png`, `${USER}/${ELEMENT}/${B}.png`],
  ]);
  assert.deepEqual(state.removedPaths, [`${USER}/${ELEMENT}/${A}.png`, `${USER}/${ELEMENT}/${B}.png`]);
});

test("falha ao apagar a linha: 'failed' e os objetos ficam", async () => {
  const { store, methods, state } = createFakeStore({
    images: [makeImage(A, 0)],
    fail: ["deleteRow"],
  });
  const outcome = await deleteElement({ store }, USER, ELEMENT, "ana");
  assert.deepEqual(outcome, { ok: false, error: { code: "failed" } });
  assert.deepEqual(methods(), ["findOwned", "listImages", "deleteRow"]);
  assert.deepEqual(state.removedPaths, []);
  assert.equal(state.rows.length, 1);
});

test("falha ao remover objetos depois da linha: a exclusão segue ok (erro só é registrado)", async () => {
  const { store, state } = createFakeStore({
    images: [makeImage(A, 0)],
    fail: ["removeObjects"],
  });
  const outcome = await deleteElement({ store }, USER, ELEMENT, "ana");
  assert.deepEqual(outcome, { ok: true, id: ELEMENT });
  assert.equal(state.rows.length, 0, "o elemento já saiu do banco");
});

test("sem confirmHandle (rota web): exclui direto, como antes", async () => {
  const { store, state } = withImages();
  const outcome = await deleteElement({ store }, USER, ELEMENT);
  assert.deepEqual(outcome, { ok: true, id: ELEMENT });
  assert.equal(state.rows.length, 0);
});
