import assert from "node:assert/strict";
import { test } from "node:test";

import {
  assignNewLabels,
  SKILL_MATERIALS_MAX,
  SKILL_NAME_MAX,
  SKILL_PROMPT_MAX,
  SKILL_SUMMARY_MAX,
  SKILL_TEXT_MAX,
  counterText,
  defaultMaterialLabel,
  emptyToNull,
  findRepeatedLabel,
  isValidMaterialLabel,
  mergePickedMaterials,
  nextFreeMaterialLabel,
  overlongFields,
  toSkillPatchPayload,
  toSkillPayload,
} from "./skills-ui.ts";

test("defaultMaterialLabel numera os materiais a partir de 1", () => {
  assert.equal(defaultMaterialLabel(0), "Image1");
  assert.equal(defaultMaterialLabel(1), "Image2");
  assert.equal(defaultMaterialLabel(8), "Image9");
});

test("isValidMaterialLabel aceita a regra do backend", () => {
  assert.equal(isValidMaterialLabel("Image1"), true);
  assert.equal(isValidMaterialLabel("a"), true);
  assert.equal(isValidMaterialLabel("A_b9"), true);
  assert.equal(isValidMaterialLabel("1img"), false);
  assert.equal(isValidMaterialLabel("a b"), false);
  assert.equal(isValidMaterialLabel("Image-1"), false);
  assert.equal(isValidMaterialLabel(""), false);
  assert.equal(isValidMaterialLabel("x".repeat(21)), false);
});

test("findRepeatedLabel acha a repetição sem diferenciar caixa", () => {
  assert.equal(findRepeatedLabel(["Image1", "Image2"]), null);
  assert.equal(findRepeatedLabel(["image1", "Image1"]), "Image1");
  assert.equal(findRepeatedLabel(["Image1", "image1"]), "image1");
});

test("nextFreeMaterialLabel dá o primeiro Image<n> livre", () => {
  assert.equal(nextFreeMaterialLabel([]), "Image1");
  assert.equal(nextFreeMaterialLabel(["Image1"]), "Image2");
  assert.equal(nextFreeMaterialLabel(["Image1", "Image2"]), "Image3");
  // Um buraco é reaproveitado.
  assert.equal(nextFreeMaterialLabel(["Image1", "Image3"]), "Image2");
  // Sem diferenciar caixa: "image1" ocupa o Image1.
  assert.equal(nextFreeMaterialLabel(["image1"]), "Image2");
  // Rótulos fora da sequência não empurram o contador.
  assert.equal(nextFreeMaterialLabel(["Capa"]), "Image1");
});

test("assignNewLabels dá rótulos distintos a um lote, em skill nova", () => {
  assert.deepEqual(assignNewLabels([], 3), ["Image1", "Image2", "Image3"]);
  assert.deepEqual(assignNewLabels([], 0), []);
  assert.deepEqual(assignNewLabels([], 1), ["Image1"]);
});

test("assignNewLabels não colide com os rótulos mantidos", () => {
  // Skill com Image1 e Image2 mantidos: o lote começa no Image3.
  assert.deepEqual(assignNewLabels(["Image1", "Image2"], 2), ["Image3", "Image4"]);
  // Sem diferenciar caixa: "image1" ocupa o Image1.
  assert.deepEqual(assignNewLabels(["image1"], 2), ["Image2", "Image3"]);
  // Um buraco é reaproveitado.
  assert.deepEqual(assignNewLabels(["Image1", "Image3"], 2), ["Image2", "Image4"]);
});

test("assignNewLabels acumula os rótulos que atribui", () => {
  const labels = assignNewLabels(["Image1"], 3);
  assert.deepEqual(labels, ["Image2", "Image3", "Image4"]);
  assert.equal(new Set(labels.map((label) => label.toLowerCase())).size, labels.length);
});

test("mergePickedMaterials: primeiro lote rotula as novas", () => {
  const merged = mergePickedMaterials([], ["data:a", "data:b"], []);
  assert.deepEqual(merged, [
    { label: "Image1", dataUrl: "data:a" },
    { label: "Image2", dataUrl: "data:b" },
  ]);
});

test("mergePickedMaterials: segundo lote preserva os rótulos dos anteriores", () => {
  const existing = [
    { label: "Image1", dataUrl: "data:a" },
    { label: "Image2", dataUrl: "data:b" },
  ];
  const merged = mergePickedMaterials(existing, ["data:a", "data:b", "data:c"], []);
  assert.deepEqual(merged, [
    { label: "Image1", dataUrl: "data:a" },
    { label: "Image2", dataUrl: "data:b" },
    { label: "Image3", dataUrl: "data:c" },
  ]);
});

test("mergePickedMaterials: rótulo renomeado e depois adicionar preserva o nome", () => {
  const existing = [
    { label: "Rosto", dataUrl: "data:a" },
    { label: "Image2", dataUrl: "data:b" },
  ];
  const merged = mergePickedMaterials(existing, ["data:a", "data:b", "data:c"], []);
  assert.deepEqual(merged, [
    // O rótulo que o usuário digitado continua com a sua imagem.
    { label: "Rosto", dataUrl: "data:a" },
    { label: "Image2", dataUrl: "data:b" },
    // O novo não pode reaproveitar "Image2", que já está em uso.
    { label: "Image1", dataUrl: "data:c" },
  ]);
});

test("mergePickedMaterials: remover do meio preserva o rótulo dos que sobram", () => {
  const existing = [
    { label: "Image1", dataUrl: "data:a" },
    { label: "Image2", dataUrl: "data:b" },
    { label: "Image3", dataUrl: "data:c" },
  ];
  // O seletor devolve a lista sem o item do meio.
  const merged = mergePickedMaterials(existing, ["data:a", "data:c"], []);
  assert.deepEqual(merged, [
    { label: "Image1", dataUrl: "data:a" },
    { label: "Image3", dataUrl: "data:c" },
  ]);
});

test("mergePickedMaterials: os rótulos mantidos entram na conta dos novos", () => {
  const merged = mergePickedMaterials([], ["data:a"], ["Image1", "Image2"]);
  assert.deepEqual(merged, [{ label: "Image3", dataUrl: "data:a" }]);
});

test("counterText mostra n/max", () => {
  assert.equal(counterText("", 200), "0/200");
  assert.equal(counterText("abc", 40), "3/40");
});

test("overlongFields aponta cada campo acima do limite", () => {
  const base = {
    name: "",
    summary: "",
    whenToUse: "",
    howToUse: "",
    expectedOutput: "",
    presetPrompt: "",
  };
  assert.deepEqual(overlongFields(base), []);
  assert.deepEqual(
    overlongFields({
      ...base,
      name: "x".repeat(SKILL_NAME_MAX + 1),
      summary: "x".repeat(SKILL_SUMMARY_MAX + 1),
      whenToUse: "x".repeat(SKILL_TEXT_MAX + 1),
      howToUse: "x".repeat(SKILL_TEXT_MAX + 1),
      expectedOutput: "x".repeat(SKILL_TEXT_MAX + 1),
      presetPrompt: "x".repeat(SKILL_PROMPT_MAX + 1),
    }),
    ["name", "summary", "whenToUse", "howToUse", "expectedOutput", "presetPrompt"],
  );
  // No limite exato ainda é válido.
  assert.deepEqual(
    overlongFields({
      ...base,
      name: "x".repeat(SKILL_NAME_MAX),
      summary: "x".repeat(SKILL_SUMMARY_MAX),
      whenToUse: "x".repeat(SKILL_TEXT_MAX),
      howToUse: "x".repeat(SKILL_TEXT_MAX),
      expectedOutput: "x".repeat(SKILL_TEXT_MAX),
      presetPrompt: "x".repeat(SKILL_PROMPT_MAX),
    }),
    [],
  );
});

test("emptyToNull transforma string vazia em null e preserva o resto", () => {
  assert.equal(emptyToNull(""), null);
  assert.equal(emptyToNull("   "), null);
  assert.equal(emptyToNull("texto"), "texto");
});

test("toSkillPayload omite os campos opcionais vazios", () => {
  const payload = toSkillPayload({
    name: "  Minha skill  ",
    summary: " Resumo ",
    whenToUse: "",
    howToUse: "  ",
    expectedOutput: "algo",
    presetPrompt: "",
    outputType: "video",
    materials: [{ label: "Image1", dataUrl: "data:image/png;base64,AAA" }],
  });
  assert.equal(payload.name, "Minha skill");
  assert.equal(payload.summary, "Resumo");
  assert.equal("whenToUse" in payload, false);
  assert.equal("howToUse" in payload, false);
  assert.equal("presetPrompt" in payload, false);
  assert.equal(payload.expectedOutput, "algo");
  assert.equal(payload.outputType, "video");
  assert.equal(payload.materials.length, 1);
});

test("toSkillPatchPayload leva os materiais mantidos por id", () => {
  const payload = toSkillPatchPayload({
    name: "Skill",
    summary: "Resumo",
    whenToUse: "quando",
    howToUse: "como",
    expectedOutput: "saida",
    presetPrompt: "prompt",
    outputType: "image",
    keptMaterialIds: ["a", "b"],
    newMaterials: [{ label: "Image3", dataUrl: "data:image/png;base64,AAA" }],
  });
  assert.deepEqual(payload.keepMaterialIds, ["a", "b"]);
  assert.equal(payload.materials.length, 1);
  assert.equal(payload.materials[0].label, "Image3");
  assert.equal(payload.whenToUse, "quando");
});

test("toSkillPatchPayload limpa os opcionais vazios (null, não ausência)", () => {
  // No PATCH a ausência significa "manter": campo vazio precisa chegar como
  // null para que a coluna seja limpa.
  const payload = toSkillPatchPayload({
    name: "Skill",
    summary: "Resumo",
    whenToUse: "",
    howToUse: "   ",
    expectedOutput: "so esse",
    presetPrompt: "",
    outputType: "image",
    keptMaterialIds: [],
    newMaterials: [],
  });
  assert.equal(payload.whenToUse, null);
  assert.equal(payload.howToUse, null);
  assert.equal(payload.presetPrompt, null);
  assert.equal(payload.expectedOutput, "so esse");
  // A capa não mexe quando o campo não vem.
  assert.equal("coverDataUrl" in payload, false);
});

test("toSkillPatchPayload manda a capa nova e limpa a capa removida", () => {
  const base = {
    name: "Skill",
    summary: "Resumo",
    whenToUse: "",
    howToUse: "",
    expectedOutput: "",
    presetPrompt: "",
    outputType: "image" as const,
    keptMaterialIds: [],
    newMaterials: [],
  };

  const withCover = toSkillPatchPayload({
    ...base,
    coverDataUrl: "data:image/png;base64,AAA",
  });
  assert.equal(withCover.coverDataUrl, "data:image/png;base64,AAA");

  // Capa removida: o PATCH leva null e a rota limpa a coluna.
  const removedCover = toSkillPatchPayload({
    ...base,
    coverDataUrl: null,
  });
  assert.equal(removedCover.coverDataUrl, null);

  // Sem o campo, a capa não é tocada.
  const untouched = toSkillPatchPayload(base);
  assert.equal("coverDataUrl" in untouched, false);
});

test("o limite de materiais é 9", () => {
  assert.equal(SKILL_MATERIALS_MAX, 9);
});
