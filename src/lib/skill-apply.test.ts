import assert from "node:assert/strict";
import test from "node:test";

import type { Skill } from "@/types";

import { extractHandles } from "./runware/prompt-refs.ts";
import {
  applySkillPlan,
  attachmentOverflow,
  baseAttachmentIds,
  buildLabelIndex,
  isCurrentApply,
  nextUndoState,
  removeAddedIds,
  rewriteMaterialRefs,
  shouldAttachMaterials,
  shouldConsumeSkill,
} from "./skill-apply.ts";

function makeSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: "skill-1",
    name: "Retrato",
    summary: "Resumo",
    whenToUse: null,
    howToUse: null,
    expectedOutput: null,
    outputType: "image",
    presetPrompt: "@Image1 em estúdio",
    coverUrl: null,
    materials: [
      { id: "m2", label: "Image2", url: "https://exemplo/2", sortOrder: 1 },
      { id: "m1", label: "Image1", url: "https://exemplo/1", sortOrder: 0 },
    ],
    createdAt: "2026-12-16T00:00:00Z",
    updatedAt: "2026-12-16T00:00:00Z",
    ...overrides,
  };
}

test("applySkillPlan devolve prompt, modo e materiais ordenados por sortOrder", () => {
  assert.deepEqual(applySkillPlan(makeSkill()), {
    prompt: "@Image1 em estúdio",
    mode: "image",
    materials: [
      { label: "Image1", url: "https://exemplo/1" },
      { label: "Image2", url: "https://exemplo/2" },
    ],
  });
});

test("applySkillPlan com presetPrompt nulo usa prompt vazio e preserva o modo de vídeo", () => {
  const plan = applySkillPlan(makeSkill({ presetPrompt: null, outputType: "video", materials: [] }));

  assert.deepEqual(plan, { prompt: "", mode: "video", materials: [] });
});

test("rewriteMaterialRefs troca @Image1 por image 1 quando o índice do anexo é 1", () => {
  assert.equal(
    rewriteMaterialRefs("Use @Image1 de referência", { Image1: 1 }),
    "Use image 1 de referência",
  );
});

test("rewriteMaterialRefs corresponde ao rótulo sem diferenciar maiúsculas", () => {
  assert.equal(
    rewriteMaterialRefs("@image1 e @IMAGE2", { Image1: 1, Image2: 2 }),
    "image 1 e image 2",
  );
});

test("rewriteMaterialRefs renumera rótulos que não batem com o índice do anexo", () => {
  assert.equal(
    rewriteMaterialRefs("Use @Foto e @Logo", { Foto: 2, Logo: 1 }),
    "Use image 2 e image 1",
  );
});

test("rewriteMaterialRefs troca todas as ocorrências do mesmo rótulo", () => {
  assert.equal(
    rewriteMaterialRefs("@Foto antes, @foto depois", { Foto: 3 }),
    "image 3 antes, image 3 depois",
  );
});

test("rewriteMaterialRefs respeita limite de palavra: não toca @Image10 nem texto colado", () => {
  const map = { Image1: 1 };
  assert.equal(rewriteMaterialRefs("@Image10", map), "@Image10");
  assert.equal(rewriteMaterialRefs("x@Image1", map), "x@Image1");
  assert.equal(rewriteMaterialRefs("mail a@Image1.com", map), "mail a@Image1.com");
  assert.equal(rewriteMaterialRefs("(@Image1)", map), "(image 1)");
});

test("rewriteMaterialRefs não troca handles que não são rótulos da skill", () => {
  // Um handle de elemento chamado Image1 existe; dentro do apply o rótulo da
  // skill vence (é reescrito), mas @Rick, que não é rótulo da skill, fica.
  assert.equal(
    rewriteMaterialRefs("@Image1 com @Rick", { Image1: 1 }),
    "image 1 com @Rick",
  );
  assert.equal(
    rewriteMaterialRefs("@Rick com @Image2", { Image1: 1 }),
    "@Rick com @Image2",
  );
});

test("rewriteMaterialRefs não reescreve quando o mapa está vazio ou tem índice inválido", () => {
  assert.equal(rewriteMaterialRefs("@Image1", {}), "@Image1");
  assert.equal(rewriteMaterialRefs("@Image1", { Image1: 0 }), "@Image1");
  assert.equal(rewriteMaterialRefs("@Image1", { Image1: -2 }), "@Image1");
  assert.equal(rewriteMaterialRefs("", { Image1: 1 }), "");
});

test("rewriteMaterialRefs escapa caracteres especiais no rótulo", () => {
  assert.equal(
    rewriteMaterialRefs("@Image.1 aqui", { "Image.1": 4 }),
    "image 4 aqui",
  );
});

// A referência emitida é texto natural sem `@`: o handle-parser do modelo não a
// lê como handle de elemento, então o material da skill não colide com um
// `@handle` do usuário (os modelos de convenção `atImage` recebem a legenda dos
// anexos que o servidor anexa ao prompt).
test("rewriteMaterialRefs: a referência emitida não vira handle de elemento", () => {
  const rewritten = rewriteMaterialRefs("@Image1 em estúdio com @Rick", {
    Image1: 1,
    Image2: 2,
  });

  assert.equal(rewritten, "image 1 em estúdio com @Rick");
  assert.deepEqual(extractHandles(rewritten), ["Rick"]);
});

test("rewriteMaterialRefs: um material só não deixa nenhum handle no prompt", () => {
  const rewritten = rewriteMaterialRefs("@Image1 em estúdio", { Image1: 1 });

  assert.equal(rewritten, "image 1 em estúdio");
  assert.deepEqual(extractHandles(rewritten), []);
});

test("shouldConsumeSkill: uma skill pendente e ainda não consumida deve ser aplicada", () => {
  assert.equal(
    shouldConsumeSkill({ pending: makeSkill(), consumed: null }),
    true,
  );
});

test("shouldConsumeSkill: a mesma skill pendente não é aplicada duas vezes", () => {
  assert.equal(
    shouldConsumeSkill({ pending: makeSkill(), consumed: "skill-1" }),
    false,
  );
});

test("shouldConsumeSkill: sem skill pendente nada é consumido", () => {
  assert.equal(shouldConsumeSkill({ pending: null, consumed: null }), false);
  assert.equal(shouldConsumeSkill({ pending: null, consumed: "skill-1" }), false);
});

test("shouldConsumeSkill: outra skill pendente é aplicada mesmo após uma consumida", () => {
  assert.equal(
    shouldConsumeSkill({
      pending: makeSkill({ id: "skill-2" }),
      consumed: "skill-1",
    }),
    true,
  );
});

// ---- F5: o índice do anexo de cada material ----

test("buildLabelIndex numera os materiais a partir dos anexos que já existiam", () => {
  const index = buildLabelIndex({
    beforeIds: ["a", "b"],
    afterIds: ["a", "b", "m1", "m2"],
    downloaded: [
      { id: "m1", label: "Image1" },
      { id: "m2", label: "Image2" },
    ],
  });

  assert.deepEqual(index, { Image1: 3, Image2: 4 });
});

test("buildLabelIndex sem anexos prévios começa no 1", () => {
  const index = buildLabelIndex({
    beforeIds: [],
    afterIds: ["m1"],
    downloaded: [{ id: "m1", label: "Image1" }],
  });

  assert.deepEqual(index, { Image1: 1 });
});

test("buildLabelIndex deixa de fora o material que o modelo recusou", () => {
  // O modelo aceitou só o primeiro: o segundo foi cortado pelo limite.
  const index = buildLabelIndex({
    beforeIds: [],
    afterIds: ["m1"],
    downloaded: [
      { id: "m1", label: "Image1" },
      { id: "m2", label: "Image2" },
    ],
  });

  assert.deepEqual(index, { Image1: 1 });
  assert.equal("Image2" in index, false);
});

test("buildLabelIndex deixa de fora o material que falhou no download", () => {
  const index = buildLabelIndex({
    beforeIds: ["a"],
    afterIds: ["a", "m1"],
    downloaded: [
      { id: "m1", label: "Image1" },
      { id: "m2", label: "Image2" },
    ],
  });

  assert.deepEqual(index, { Image1: 2 });
  assert.equal("Image2" in index, false);
});

test("buildLabelIndex não renumera os anexos que já estavam lá", () => {
  const index = buildLabelIndex({
    beforeIds: ["a", "b", "c"],
    afterIds: ["a", "b", "c", "m1"],
    downloaded: [{ id: "m1", label: "Image1" }],
  });

  assert.deepEqual(index, { Image1: 4 });
});

test("buildLabelIndex com nenhum material baixado devolve um mapa vazio", () => {
  assert.deepEqual(
    buildLabelIndex({ beforeIds: ["a"], afterIds: ["a"], downloaded: [] }),
    {},
  );
});

test("buildLabelIndex: o prompt reescrito aponta para o índice certo com anexos prévios", () => {
  const index = buildLabelIndex({
    beforeIds: ["a", "b"],
    afterIds: ["a", "b", "m1", "m2"],
    downloaded: [
      { id: "m1", label: "Image1" },
      { id: "m2", label: "Image2" },
    ],
  });

  assert.equal(
    rewriteMaterialRefs("@Image1 e @Image2", index),
    "image 3 e image 4",
  );
});

// ---- F2: o desfazer remove só o que a skill adicionou ----

test("removeAddedIds remove os anexos da skill e preserva os outros", () => {
  const result = removeAddedIds(["a", "m1", "b", "m2"], ["m1", "m2"]);

  assert.deepEqual(result, ["a", "b"]);
});

test("removeAddedIds preserva o anexo que o usuário colocou depois da skill", () => {
  const result = removeAddedIds(["m1", "novo"], ["m1"]);

  assert.deepEqual(result, ["novo"]);
});

test("removeAddedIds com uma lista vazia não muda nada", () => {
  assert.deepEqual(removeAddedIds(["a", "b"], []), ["a", "b"]);
});

test("removeAddedIds sem anexos devolve uma lista vazia", () => {
  assert.deepEqual(removeAddedIds([], ["m1"]), []);
});

// ---- F1: o último apply vence ----

test("isCurrentApply: o apply corrente continua válido", () => {
  assert.equal(isCurrentApply(3, 3), true);
});

test("isCurrentApply: um apply substituído por outro é descartado", () => {
  assert.equal(isCurrentApply(2, 3), false);
});

// ---- N1/R1: decidir sobre os materiais com o schema do modo de destino ----

test("shouldAttachMaterials: sem schema carregado os materiais são anexados", () => {
  // Composer recém-montado: o catálogo está vazio e o `canAttach` é `false`
  // por falta de informação, não por recusa do modelo.
  assert.equal(
    shouldAttachMaterials({ schemaLoaded: false, canAttach: false, modeChanges: false }),
    true,
  );
});

test("shouldAttachMaterials: com o schema carregado, o que o modelo decide vale", () => {
  assert.equal(
    shouldAttachMaterials({ schemaLoaded: true, canAttach: true, modeChanges: false }),
    true,
  );
  assert.equal(
    shouldAttachMaterials({ schemaLoaded: true, canAttach: false, modeChanges: false }),
    false,
  );
});

test("shouldAttachMaterials: com o modo mudando, o schema do modo de origem não decide", () => {
  // Skill de imagem aplicada no modo vídeo: o schema em mãos é o de um
  // text-to-video (sem `referenceImages`), e não diz nada sobre o destino.
  assert.equal(
    shouldAttachMaterials({ schemaLoaded: true, canAttach: false, modeChanges: true }),
    true,
  );
  assert.equal(
    shouldAttachMaterials({ schemaLoaded: true, canAttach: true, modeChanges: true }),
    true,
  );
});

test("shouldAttachMaterials: os quatro casos de modo e schema", () => {
  const cases = [
    { schemaLoaded: true, canAttach: true, modeChanges: false, expected: true },
    { schemaLoaded: true, canAttach: false, modeChanges: false, expected: false },
    { schemaLoaded: false, canAttach: true, modeChanges: false, expected: true },
    { schemaLoaded: false, canAttach: false, modeChanges: false, expected: true },
    { schemaLoaded: true, canAttach: true, modeChanges: true, expected: true },
    { schemaLoaded: true, canAttach: false, modeChanges: true, expected: true },
    { schemaLoaded: false, canAttach: true, modeChanges: true, expected: true },
    { schemaLoaded: false, canAttach: false, modeChanges: true, expected: true },
  ];

  for (const item of cases) {
    assert.equal(
      shouldAttachMaterials({
        schemaLoaded: item.schemaLoaded,
        canAttach: item.canAttach,
        modeChanges: item.modeChanges,
      }),
      item.expected,
      `schemaLoaded=${item.schemaLoaded} canAttach=${item.canAttach} modeChanges=${item.modeChanges}`,
    );
  }
});

// ---- R2: o aviso de anexos acima do limite do modelo ----

test("attachmentOverflow não avisa quando as imagens cabem no limite", () => {
  assert.equal(attachmentOverflow({ count: 3, limit: 4 }), null);
  assert.equal(attachmentOverflow({ count: 4, limit: 4 }), null);
  assert.equal(attachmentOverflow({ count: 0, limit: 4 }), null);
});

test("attachmentOverflow avisa quantas imagens removê para gerar", () => {
  assert.equal(
    attachmentOverflow({ count: 6, limit: 4 }),
    "Este modelo aceita até 4 imagens: remova 2 para gerar.",
  );
  assert.equal(
    attachmentOverflow({ count: 9, limit: 1 }),
    "Este modelo aceita até 1 imagem: remova 8 para gerar.",
  );
});

// ---- N2: o índice de B não pode contar os materiais de A ----

test("baseAttachmentIds tira do snapshot os materiais da skill anterior", () => {
  const ids = baseAttachmentIds({
    snapshotIds: ["user", "mA"],
    previousAddedIds: ["mA"],
  });

  assert.deepEqual(ids, ["user"]);
});

test("baseAttachmentIds sem skill anterior mantém o snapshot inteiro", () => {
  const ids = baseAttachmentIds({
    snapshotIds: ["user", "mA"],
    previousAddedIds: [],
  });

  assert.deepEqual(ids, ["user", "mA"]);
});

test("o índice de B sobre A aponta para a imagem 1, não para a 3", () => {
  // Reproduz o caso do probe: A tem um material (mA) e B tem outro (mB).
  const beforeIds = baseAttachmentIds({
    snapshotIds: ["mA"],
    previousAddedIds: ["mA"],
  });
  const index = buildLabelIndex({
    beforeIds,
    afterIds: ["mB"],
    downloaded: [{ id: "mB", label: "Foto" }],
  });

  assert.deepEqual(index, { Foto: 1 });
  assert.equal(rewriteMaterialRefs("use @Foto", index), "use image 1");
});

test("o índice de B sobre A com um anexo do usuário aponta para a imagem 2", () => {
  const beforeIds = baseAttachmentIds({
    snapshotIds: ["user", "mA"],
    previousAddedIds: ["mA"],
  });
  const index = buildLabelIndex({
    beforeIds,
    afterIds: ["user", "mB"],
    downloaded: [{ id: "mB", label: "Foto" }],
  });

  assert.deepEqual(index, { Foto: 2 });
});

// ---- R3: o caminho exato que o composer percorre ----

test("o caminho de produção do índice: desfazer A, tirar o snapshot e indexar B", () => {
  // A mesma sequência que `applySkill` faz no composer: a skill anterior é
  // desfeita, o snapshot é tirado e o `beforeIds` sai de `baseAttachmentIds`.
  const previousUndo = { prompt: "original", mode: "image", addedIds: ["mA"] };
  const snapshotIds = ["mA"];

  const beforeIds = baseAttachmentIds({
    snapshotIds,
    previousAddedIds: previousUndo?.addedIds ?? [],
  });
  const index = buildLabelIndex({
    beforeIds,
    afterIds: ["mB"],
    downloaded: [{ id: "mB", label: "Foto" }],
  });

  assert.deepEqual(beforeIds, []);
  assert.deepEqual(index, { Foto: 1 });
  assert.equal(rewriteMaterialRefs("use @Foto", index), "use image 1");
});

test("o caminho de produção do índice: os anexos do usuário não são contados como da skill", () => {
  const previousUndo = { prompt: "original", mode: "image", addedIds: ["mA"] };
  const snapshotIds = ["user", "mA"];

  const beforeIds = baseAttachmentIds({
    snapshotIds,
    previousAddedIds: previousUndo?.addedIds ?? [],
  });
  const index = buildLabelIndex({
    beforeIds,
    afterIds: ["user", "mB"],
    downloaded: [{ id: "mB", label: "Foto" }],
  });

  assert.deepEqual(beforeIds, ["user"]);
  assert.deepEqual(index, { Foto: 2 });
});

// ---- N3: o desfazer de B volta ao estado de antes da primeira skill ----

test("nextUndoState sem skill anterior usa o snapshot", () => {
  const undo = nextUndoState({
    previous: null,
    snapshot: { prompt: "prompt do usuário", mode: "image" },
  });

  assert.deepEqual(undo, {
    prompt: "prompt do usuário",
    mode: "image",
    addedIds: [],
  });
});

test("nextUndoState com skill anterior volta ao estado de antes da primeira", () => {
  const undo = nextUndoState({
    previous: { prompt: "prompt do usuário", mode: "image", addedIds: ["mA"] },
    snapshot: { prompt: "prompt da skill A", mode: "video" },
  });

  assert.deepEqual(undo, {
    prompt: "prompt do usuário",
    mode: "image",
    addedIds: [],
  });
});
