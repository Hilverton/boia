import assert from "node:assert/strict";
import test from "node:test";

import type { ModelInputSpec, RunwareModel } from "@/types";

import { ELEMENT_KIND_OPTIONS, ELEMENT_STATUS_OPTIONS, elementKindLabel, elementStatusLabel } from "./element-filters.ts";
import { suggestElementName } from "./element-seed.ts";
import { referenceLabelText } from "./reference-labels.ts";
import { attachmentOverflow } from "./skill-apply.ts";
import { buildCreateSkillSchema, buildPatchSkillSchema, createSkillSchema } from "./skills-validation.ts";
import { audioFileError, AUDIO_TYPE_MESSAGE } from "./audio-reference.ts";
import { videoFileError, VIDEO_SIZE_MESSAGE } from "./video-reference.ts";
import { normalizeUploadLabel } from "./uploads.ts";
import { gateAudioReferences } from "./runware/audio-references.ts";
import { validateInputImages } from "./runware/constraints.ts";
import { validateFrameImageCount } from "./runware/frame-images.ts";
import { buildRecreateRequest, planRecreate, RECREATE_UNSUPPORTED_TYPE_ERROR, type RecreateSource } from "./runware/recreate-request.ts";
import { toUiModel } from "./runware/model-adapter.ts";

const USER = "11111111-1111-4111-8111-111111111111";

function readyImageRow(overrides: Partial<RecreateSource> = {}): RecreateSource {
  return {
    type: "image",
    status: "ready",
    prompt: "a lighthouse at dusk",
    negative_prompt: null,
    model_key: "model-x",
    aspect_ratio: "1:1",
    project_id: "project-1",
    quality: null,
    params: {},
    ...overrides,
  };
}

test("attachmentOverflow: pt-BR default is unchanged, en-US and es-ES localize it", () => {
  assert.equal(
    attachmentOverflow({ count: 3, limit: 1 }),
    "Este modelo aceita até 1 imagem: remova 2 para gerar.",
  );
  assert.equal(
    attachmentOverflow({ count: 3, limit: 1 }, "pt-BR"),
    "Este modelo aceita até 1 imagem: remova 2 para gerar.",
  );
  assert.equal(
    attachmentOverflow({ count: 3, limit: 1 }, "en-US"),
    "This model accepts up to 1 image: remove 2 to generate.",
  );
  assert.equal(
    attachmentOverflow({ count: 5, limit: 3 }, "en-US"),
    "This model accepts up to 3 images: remove 2 to generate.",
  );
  assert.equal(
    attachmentOverflow({ count: 5, limit: 3 }, "es-ES"),
    "Este modelo acepta hasta 3 imágenes: quita 2 para generar.",
  );
  assert.equal(attachmentOverflow({ count: 1, limit: 1 }, "en-US"), null);
});

test("planRecreate: refusals are localized and the pt-BR default is byte-for-byte", () => {
  const unsupported = readyImageRow({ type: "text" });
  assert.deepEqual(planRecreate(unsupported, USER), {
    ok: false,
    status: 422,
    error: "Só é possível recriar gerações de imagem ou vídeo.",
  });
  assert.equal(RECREATE_UNSUPPORTED_TYPE_ERROR, "Só é possível recriar gerações de imagem ou vídeo.");
  assert.equal(
    (planRecreate(unsupported, USER, "en-US") as { error: string }).error,
    "Only image or video generations can be recreated.",
  );
  assert.equal(
    (planRecreate(readyImageRow({ status: "running" }), USER, "en-US") as { error: string }).error,
    "Only finished generations can be recreated.",
  );
  assert.equal(
    (planRecreate(readyImageRow({ status: "running" }), USER, "es-ES") as { error: string }).error,
    "Solo se pueden recrear generaciones completadas.",
  );
  assert.equal(
    (planRecreate(readyImageRow({ model_key: null }), USER, "en-US") as { error: string }).error,
    "This generation cannot be recreated.",
  );
  assert.equal(planRecreate(readyImageRow(), USER, "es-ES").ok, true);
});

test("buildRecreateRequest: refusal before any Storage call uses the requested locale", async () => {
  const storage = {
    exists: async () => {
      throw new Error("not reached");
    },
    download: async () => {
      throw new Error("not reached");
    },
    copy: async () => {
      throw new Error("not reached");
    },
    remove: async () => {
      throw new Error("not reached");
    },
  };
  const built = await buildRecreateRequest({
    row: readyImageRow({ model_key: null }),
    userId: USER,
    storage,
    locale: "es-ES",
  });
  assert.deepEqual(built, {
    ok: false,
    status: 422,
    error: "Esta generación no se puede recrear.",
  });
});

test("validateInputImages: message text follows the locale, pt-BR stays the default", () => {
  const constraints = [
    {
      operation: "width",
      parameters: ["inputs.referenceImages"],
      scope: "each",
      minimum: 512,
    },
  ];
  const images = [{ width: 256, height: 256 }];
  const [ptDefault] = validateInputImages(constraints, "referenceImages", images);
  assert.equal(ptDefault.message, "Imagem 1: largura 256 px abaixo do mínimo de 512 px.");
  const [pt] = validateInputImages(constraints, "referenceImages", images, undefined, "pt-BR");
  assert.equal(pt.message, "Imagem 1: largura 256 px abaixo do mínimo de 512 px.");
  const [en] = validateInputImages(constraints, "referenceImages", images, undefined, "en-US");
  assert.equal(en.message, "Image 1: width 256 px is below the minimum of 512 px.");
  const [es] = validateInputImages(constraints, "referenceImages", images, undefined, "es-ES");
  assert.equal(es.message, "Imagen 1: anchura 256 px por debajo del mínimo de 512 px.");
  // The stored fields do not change with the locale.
  assert.equal(en.operation, "width");
  assert.equal(en.bound, "minimum");
  assert.equal(en.limit, 512);
});

test("validateFrameImageCount: each message in en-US and es-ES, pt-BR default unchanged", () => {
  assert.equal(validateFrameImageCount(0, undefined), "Escolha pelo menos o primeiro quadro.");
  assert.equal(validateFrameImageCount(0, undefined, "en-US"), "Choose at least the first frame.");
  assert.equal(
    validateFrameImageCount(0, undefined, "es-ES"),
    "Elige al menos el primer fotograma.",
  );
  const needsTwo: ModelInputSpec = { type: "array", minItems: 2, maxItems: 2 };
  assert.equal(
    validateFrameImageCount(1, needsTwo, "en-US"),
    "This model needs 2 frames.",
  );
  assert.equal(
    validateFrameImageCount(3, undefined, "es-ES"),
    "Máximo de 2 fotogramas para este modelo.",
  );
  const onlyFirst: ModelInputSpec = { type: "array", maxItems: 1 };
  assert.equal(
    validateFrameImageCount(2, onlyFirst, "en-US"),
    "This model only accepts the first frame.",
  );
  assert.equal(
    validateFrameImageCount(2, onlyFirst),
    "Este modelo aceita só o primeiro quadro.",
  );
  assert.equal(validateFrameImageCount(2, undefined), null);
});

test("gateAudioReferences: messages follow the locale", () => {
  const none = gateAudioReferences({}, 1, "en-US");
  assert.deepEqual(none, { ok: false, error: "This model does not accept reference audio." });
  const single: Record<string, ModelInputSpec> = { audio: { type: "string" } };
  assert.deepEqual(gateAudioReferences(single, 2, "es-ES"), {
    ok: false,
    error: "Este modelo admite solo un audio de referencia.",
  });
  const list: Record<string, ModelInputSpec> = {
    referenceAudios: { type: "array", maxItems: 2 },
  };
  assert.deepEqual(gateAudioReferences(list, 3, "en-US"), {
    ok: false,
    error: "Too many reference audio files for this model.",
  });
  assert.deepEqual(gateAudioReferences(list, 3), {
    ok: false,
    error: "Muitos áudios de referência para este modelo.",
  });
});

test("audioFileError and videoFileError: en-US and es-ES, pt-BR default unchanged", () => {
  const wav = { name: "take.wav", type: "audio/wav", size: 10 };
  assert.equal(audioFileError(wav), AUDIO_TYPE_MESSAGE);
  assert.equal(audioFileError(wav, "pt-BR"), "Use um áudio MP3 (.mp3) como referência.");
  assert.equal(audioFileError(wav, "en-US"), "Use an MP3 audio file (.mp3) as a reference.");
  assert.equal(audioFileError(wav, "es-ES"), "Usa un audio MP3 (.mp3) como referencia.");
  const big = { name: "take.mp3", type: "audio/mpeg", size: 5 * 1024 * 1024 };
  assert.equal(audioFileError(big, "en-US"), "The audio is over the 4 MB limit.");
  assert.equal(audioFileError(big, "es-ES"), "El audio supera el límite de 4 MB.");
  assert.equal(audioFileError({ name: "ok.mp3", type: "audio/mpeg", size: 1 }, "es-ES"), null);

  const mov = { name: "clip.mov", type: "video/quicktime", size: 1 };
  assert.equal(videoFileError(mov), "Use um vídeo MP4 (.mp4) ou WebM (.webm) como referência.");
  assert.equal(
    videoFileError(mov, "en-US"),
    "Use an MP4 (.mp4) or WebM (.webm) video as a reference.",
  );
  assert.equal(
    videoFileError(mov, "es-ES"),
    "Usa un vídeo MP4 (.mp4) o WebM (.webm) como referencia.",
  );
  const huge = { name: "clip.mp4", type: "video/mp4", size: 26 * 1024 * 1024 };
  assert.equal(videoFileError(huge), VIDEO_SIZE_MESSAGE);
  assert.equal(videoFileError(huge, "en-US"), "The video is over the 25 MB limit.");
  assert.equal(videoFileError(huge, "es-ES"), "El vídeo supera el límite de 25 MB.");
});

test("element filter labels: values stay pt-BR keys, labels follow the locale", () => {
  assert.deepEqual(
    ELEMENT_KIND_OPTIONS.map((option) => option.value),
    ["all", "personagem", "local", "adereco"],
  );
  assert.deepEqual(
    ELEMENT_KIND_OPTIONS.map((option) => option.label),
    ["Todos", "Personagens", "Locações", "Objetos"],
  );
  assert.deepEqual(
    ELEMENT_STATUS_OPTIONS.map((option) => option.value),
    ["all", "Sem status", "andamento", "Precisa de revisão", "aprovado", "Rejeitado"],
  );
  assert.equal(elementKindLabel("local"), "Locações");
  assert.equal(elementKindLabel("local", "en-US"), "Locations");
  assert.equal(elementKindLabel("adereco", "es-ES"), "Objetos");
  assert.equal(elementStatusLabel("Precisa de revisão"), "Precisa de revisão");
  assert.equal(elementStatusLabel("Precisa de revisão", "en-US"), "Needs review");
  assert.equal(elementStatusLabel("", "en-US"), "No status");
  assert.equal(elementStatusLabel("andamento", "es-ES"), "En curso");
  assert.equal(elementStatusLabel("Rejeitado", "es-ES"), "Rechazado");
});

test("suggestElementName: fallback name follows the locale", () => {
  assert.equal(suggestElementName("a cat on a roof"), "A cat on a");
  assert.equal(suggestElementName("a cat on a roof", "en-US"), "A cat on a");
  assert.equal(suggestElementName("@hero"), "Novo elemento");
  assert.equal(suggestElementName("@hero", "pt-BR"), "Novo elemento");
  assert.equal(suggestElementName("@hero", "en-US"), "New element");
  assert.equal(suggestElementName("  @hero  ", "es-ES"), "Nuevo elemento");
});

test("normalizeUploadLabel: fallback by kind follows the locale", () => {
  assert.equal(normalizeUploadLabel("", "image"), "Imagem");
  assert.equal(normalizeUploadLabel("", "video"), "Vídeo");
  assert.equal(normalizeUploadLabel("", "audio"), "Áudio");
  assert.equal(normalizeUploadLabel("", "image", "en-US"), "Image");
  assert.equal(normalizeUploadLabel("", "video", "es-ES"), "Vídeo");
  assert.equal(normalizeUploadLabel("", "audio", "es-ES"), "Audio");
  assert.equal(normalizeUploadLabel("  ok  ", "image", "en-US"), "ok");
});

test("toUiModel: the group name for a model without a creator follows the locale", () => {
  const model = {
    id: "model-x",
    air: "air-x",
    name: "Model X",
    status: "live",
    capabilities: ["text-to-image"],
    creator: "  ",
    outputKind: "image",
  } as RunwareModel;
  assert.equal(toUiModel(model)?.creator, "Outros");
  assert.equal(toUiModel(model, "pt-BR")?.creator, "Outros");
  assert.equal(toUiModel(model, "en-US")?.creator, "Others");
  assert.equal(toUiModel(model, "es-ES")?.creator, "Otros");
  assert.equal(toUiModel({ ...model, creator: "Acme" }, "en-US")?.creator, "Acme");
});

test("referenceLabelText: stored labels keep their pt-BR value and display in the locale", () => {
  assert.equal(referenceLabelText("Anexo 2"), "Anexo 2");
  assert.equal(referenceLabelText("Anexo 2", "pt-BR"), "Anexo 2");
  assert.equal(referenceLabelText("Anexo 2", "en-US"), "Attachment 2");
  assert.equal(referenceLabelText("Anexo 2", "es-ES"), "Adjunto 2");
  assert.equal(referenceLabelText("Primeiro quadro", "en-US"), "First frame");
  assert.equal(referenceLabelText("Último quadro", "en-US"), "Last frame");
  assert.equal(referenceLabelText("Primeiro quadro", "es-ES"), "Primer fotograma");
  assert.equal(referenceLabelText("Áudio 3", "en-US"), "Audio 3");
  assert.equal(referenceLabelText("Vídeo 1", "es-ES"), "Vídeo 1");
  assert.equal(referenceLabelText("@hero", "en-US"), "@hero");
});

test("skill schemas: error messages follow the locale, pt-BR default unchanged", () => {
  const messages = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
    result.success ? [] : result.error!.issues.map((issue) => issue.message);

  assert.deepEqual(messages(createSkillSchema.safeParse({ name: "", summary: "x" })), [
    "Informe o nome da skill.",
  ]);
  assert.deepEqual(messages(buildCreateSkillSchema("pt-BR").safeParse({ name: "", summary: "x" })), [
    "Informe o nome da skill.",
  ]);
  assert.deepEqual(messages(buildCreateSkillSchema("en-US").safeParse({ name: "", summary: "x" })), [
    "Enter the skill name.",
  ]);
  assert.deepEqual(
    messages(buildCreateSkillSchema("en-US").safeParse({ name: "a", summary: "b", whenToUse: "x".repeat(201) })),
    ["When to use must have at most 200 characters."],
  );
  assert.deepEqual(
    messages(buildPatchSkillSchema("es-ES").safeParse({ name: "x".repeat(41) })),
    ["El nombre debe tener como máximo 40 caracteres."],
  );
  assert.deepEqual(
    messages(
      buildCreateSkillSchema("en-US").safeParse({
        name: "a",
        summary: "b",
        materials: [
          { label: "Image1", dataUrl: "data:image/png;base64,AAAA" },
          { label: "image1", dataUrl: "data:image/png;base64,AAAA" },
        ],
      }),
    ),
    ["Material labels cannot repeat (uppercase and lowercase count as the same)."],
  );
  assert.deepEqual(
    messages(buildCreateSkillSchema("es-ES").safeParse({ name: "a", summary: "b", materials: [{ label: "1x", dataUrl: "d" }] })),
    ["Etiqueta no válida. Usa letras, números y _, empezando por una letra (ej.: Image1)."],
  );
});
