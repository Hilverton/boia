import assert from "node:assert/strict";
import test from "node:test";

import { MAX_SKILL_MATERIALS } from "./skills.ts";
import { createSkillSchema, findDuplicateLabel, patchSkillSchema } from "./skills-validation.ts";

const IMAGE = "data:image/png;base64,iVBORw0KGgo=";

function body(overrides: Record<string, unknown> = {}) {
  return { name: "Minha skill", summary: "Resumo", ...overrides };
}

function material(label: string) {
  return { label, dataUrl: IMAGE };
}

function materials(count: number) {
  return Array.from({ length: count }, (_, index) => material(`Image${index + 1}`));
}

test("create: body mínimo e defaults", () => {
  const result = createSkillSchema.safeParse(body());
  assert.equal(result.success, true);
  if (!result.success) return;
  assert.equal(result.data.outputType, "image");
  assert.deepEqual(result.data.materials, []);
  assert.equal(result.data.whenToUse, null);
  assert.equal(result.data.howToUse, null);
  assert.equal(result.data.expectedOutput, null);
  assert.equal(result.data.presetPrompt, null);
});

test("create: limites de name, summary, when/how/expected e preset", () => {
  assert.equal(createSkillSchema.safeParse(body({ name: "" })).success, false);
  assert.equal(createSkillSchema.safeParse(body({ name: "x".repeat(41) })).success, false);
  assert.equal(createSkillSchema.safeParse(body({ summary: "x".repeat(121) })).success, false);
  assert.equal(createSkillSchema.safeParse(body({ whenToUse: "x".repeat(201) })).success, false);
  assert.equal(createSkillSchema.safeParse(body({ howToUse: "x".repeat(201) })).success, false);
  assert.equal(createSkillSchema.safeParse(body({ expectedOutput: "x".repeat(201) })).success, false);
  assert.equal(createSkillSchema.safeParse(body({ presetPrompt: "x".repeat(50001) })).success, false);
  assert.equal(createSkillSchema.safeParse(body({ outputType: "audio" })).success, false);
  assert.equal(createSkillSchema.safeParse(body({ name: "x".repeat(40), summary: "x".repeat(120) })).success, true);
});

test("create: texto vazio nos opcionais vira null", () => {
  const result = createSkillSchema.safeParse(
    body({ whenToUse: "   ", howToUse: "", expectedOutput: "", presetPrompt: "" }),
  );
  assert.equal(result.success, true);
  if (!result.success) return;
  assert.equal(result.data.whenToUse, null);
  assert.equal(result.data.howToUse, null);
  assert.equal(result.data.expectedOutput, null);
  assert.equal(result.data.presetPrompt, null);
});

test("create: rótulo inválido é recusado", () => {
  for (const label of ["1img", "a b", "Image-1", "x".repeat(21), "", "_Image"]) {
    const result = createSkillSchema.safeParse(body({ materials: [material(label)] }));
    assert.equal(result.success, false, `rótulo aceito: ${JSON.stringify(label)}`);
  }
  assert.equal(createSkillSchema.safeParse(body({ materials: [material("Image1")] })).success, true);
});

test("create: rótulo duplicado é recusado mesmo com caixa diferente", () => {
  const result = createSkillSchema.safeParse(body({ materials: [material("Image1"), material("image1")] }));
  assert.equal(result.success, false);
  if (result.success) return;
  assert.ok(result.error.issues.some((issue) => issue.path.includes("materials")));
});

test("create: o 10º material é recusado", () => {
  assert.equal(createSkillSchema.safeParse(body({ materials: materials(MAX_SKILL_MATERIALS) })).success, true);
  const result = createSkillSchema.safeParse(body({ materials: materials(MAX_SKILL_MATERIALS + 1) }));
  assert.equal(result.success, false);
});

test("patch: ausência preserva o campo e vazio/null limpa", () => {
  const keep = patchSkillSchema.safeParse({ name: "Novo nome" });
  assert.equal(keep.success, true);
  if (keep.success) assert.equal(keep.data.whenToUse, undefined);

  const clear = patchSkillSchema.safeParse({ whenToUse: "", howToUse: null, presetPrompt: "   " });
  assert.equal(clear.success, true);
  if (clear.success) {
    assert.equal(clear.data.whenToUse, null);
    assert.equal(clear.data.howToUse, null);
    assert.equal(clear.data.presetPrompt, null);
  }
});

test("findDuplicateLabel: null quando todos os rótulos são únicos", () => {
  assert.equal(findDuplicateLabel([], []), null);
  assert.equal(findDuplicateLabel(["Image1", "Image2"], ["Image3"]), null);
});

test("findDuplicateLabel: detecta repetição com materiais mantidos, ignorando caixa", () => {
  assert.equal(findDuplicateLabel(["image1"], ["Image1"]), "Image1");
  assert.equal(findDuplicateLabel(["Image1"], ["image1"]), "image1");
  assert.equal(findDuplicateLabel(["Image1", "Image2"], ["Image3", "IMAGE2"]), "IMAGE2");
});

test("findDuplicateLabel: detecta repetição entre os próprios adicionados", () => {
  assert.equal(findDuplicateLabel([], ["Image1", "image1"]), "image1");
  assert.equal(findDuplicateLabel(["Image1"], ["Image2", "Image2"]), "Image2");
});

test("patch: limites, rótulos e teto de materiais", () => {
  assert.equal(patchSkillSchema.safeParse({ summary: "x".repeat(121) }).success, false);
  assert.equal(patchSkillSchema.safeParse({ outputType: "audio" }).success, false);
  assert.equal(patchSkillSchema.safeParse({ materials: [material("1img")] }).success, false);
  assert.equal(
    patchSkillSchema.safeParse({ materials: [material("A1"), material("a1")] }).success,
    false,
  );
  assert.equal(patchSkillSchema.safeParse({ materials: materials(MAX_SKILL_MATERIALS + 1) }).success, false);
  assert.equal(patchSkillSchema.safeParse({ keepMaterialIds: ["not-a-uuid"] }).success, false);
});
