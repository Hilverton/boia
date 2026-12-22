import { defineMessages } from "../define.ts";

const ptBR = {
  labelInvalid: "Rótulo inválido. Use letras, números e _, começando com uma letra (ex.: Image1).",
  labelDuplicate:
    "Rótulos de materiais não podem se repetir (maiúsculas e minúsculas contam como iguais).",
  materialsMax: (max: number) => `Máximo de ${max} materiais.`,
  materialImageInvalid: "Imagem inválida.",
  coverImageInvalid: "Imagem de capa inválida.",
  nameRequired: "Informe o nome da skill.",
  nameTooLong: (max: number) => `O nome deve ter no máximo ${max} caracteres.`,
  summaryRequired: "Informe o resumo da skill.",
  summaryTooLong: (max: number) => `O resumo deve ter no máximo ${max} caracteres.`,
  fieldTooLong: (label: string, max: number) => `${label} deve ter no máximo ${max} caracteres.`,
  fieldWhenToUse: "Quando usar",
  fieldHowToUse: "Como usar",
  fieldExpectedOutput: "Saída esperada",
  fieldPresetPrompt: "Prompt predefinido",
};

export const skillValidationMessages = defineMessages(ptBR, {
  "en-US": {
    labelInvalid:
      "Invalid label. Use letters, numbers and _, starting with a letter (e.g.: Image1).",
    labelDuplicate:
      "Material labels cannot repeat (uppercase and lowercase count as the same).",
    materialsMax: (max: number) => `Maximum of ${max} materials.`,
    materialImageInvalid: "Invalid image.",
    coverImageInvalid: "Invalid cover image.",
    nameRequired: "Enter the skill name.",
    nameTooLong: (max: number) => `The name must have at most ${max} characters.`,
    summaryRequired: "Enter the skill summary.",
    summaryTooLong: (max: number) => `The summary must have at most ${max} characters.`,
    fieldTooLong: (label: string, max: number) =>
      `${label} must have at most ${max} characters.`,
    fieldWhenToUse: "When to use",
    fieldHowToUse: "How to use",
    fieldExpectedOutput: "Expected output",
    fieldPresetPrompt: "Preset prompt",
  },
  "es-ES": {
    labelInvalid:
      "Etiqueta no válida. Usa letras, números y _, empezando por una letra (ej.: Image1).",
    labelDuplicate:
      "Las etiquetas de los materiales no pueden repetirse (mayúsculas y minúsculas cuentan como iguales).",
    materialsMax: (max: number) => `Máximo de ${max} materiales.`,
    materialImageInvalid: "Imagen no válida.",
    coverImageInvalid: "Imagen de portada no válida.",
    nameRequired: "Escribe el nombre de la skill.",
    nameTooLong: (max: number) => `El nombre debe tener como máximo ${max} caracteres.`,
    summaryRequired: "Escribe el resumen de la skill.",
    summaryTooLong: (max: number) => `El resumen debe tener como máximo ${max} caracteres.`,
    fieldTooLong: (label: string, max: number) =>
      `${label} debe tener como máximo ${max} caracteres.`,
    fieldWhenToUse: "Cuándo usar",
    fieldHowToUse: "Cómo usar",
    fieldExpectedOutput: "Resultado esperado",
    fieldPresetPrompt: "Prompt predefinido",
  },
});
