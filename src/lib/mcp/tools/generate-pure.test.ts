import assert from "node:assert/strict";
import { test } from "node:test";

import { STANDARD_SIZES } from "../../../data/models.ts";

import {
  ASPECT_RATIOS,
  buildImageBody,
  buildVideoBody,
  checkParams,
  checkRefRoles,
  DEFAULT_IMAGE_ASPECT_RATIO,
  DEFAULT_VIDEO_ASPECT_RATIO,
  emptyRefFields,
  imageMimeFromPath,
  isGenerating,
  readGeneration,
  readGenerations,
  serviceErrorMessage,
  type GenerateInput,
  type RefFields,
} from "./generate-pure.ts";

const PROJECT_ID = "5b0a3c1e-8d2f-4a6b-9c7d-1e2f3a4b5c6d";

const BASE: GenerateInput = {
  model: "bytedance:1@1",
  prompt: "uma raposa na neve",
  projectId: PROJECT_ID,
};

function fields(patch: Partial<RefFields> = {}): RefFields {
  return { ...emptyRefFields(), ...patch };
}

test("os padrões de proporção existem em STANDARD_SIZES e em ASPECT_RATIOS", () => {
  assert.ok(DEFAULT_IMAGE_ASPECT_RATIO in STANDARD_SIZES["1K"]);
  assert.ok(DEFAULT_VIDEO_ASPECT_RATIO in STANDARD_SIZES["1K"]);
  assert.ok(ASPECT_RATIOS.includes(DEFAULT_IMAGE_ASPECT_RATIO));
  assert.ok(ASPECT_RATIOS.includes(DEFAULT_VIDEO_ASPECT_RATIO));
  assert.equal(DEFAULT_IMAGE_ASPECT_RATIO, "1:1");
  assert.equal(DEFAULT_VIDEO_ASPECT_RATIO, "16:9");
});

test("buildImageBody aplica os padrões quando nenhum parâmetro é dado", () => {
  assert.deepStrictEqual(buildImageBody(BASE, fields()), {
    projectId: PROJECT_ID,
    modelId: "bytedance:1@1",
    prompt: "uma raposa na neve",
    aspectRatio: "1:1",
    quality: "1K",
    count: 1,
    ignoreMissing: false,
    attachments: [],
  });
});

test("buildImageBody mapeia params e referências de imagem para o corpo", () => {
  const body = buildImageBody(
    {
      ...BASE,
      ignoreMissingTags: true,
      params: {
        aspectRatio: "3:2",
        quality: "2K",
        count: 3,
        negativePrompt: "borrado",
      },
    },
    fields({ attachments: ["data:image/png;base64,AAAA"] }),
  );
  assert.deepStrictEqual(body, {
    projectId: PROJECT_ID,
    modelId: "bytedance:1@1",
    prompt: "uma raposa na neve",
    negativePrompt: "borrado",
    aspectRatio: "3:2",
    quality: "2K",
    count: 3,
    ignoreMissing: true,
    attachments: ["data:image/png;base64,AAAA"],
  });
});

test("buildVideoBody aplica os padrões de vídeo e omite duration/resolution quando não dados", () => {
  assert.deepStrictEqual(buildVideoBody(BASE, fields()), {
    projectId: PROJECT_ID,
    modelId: "bytedance:1@1",
    prompt: "uma raposa na neve",
    aspectRatio: "16:9",
    ignoreMissing: false,
    attachments: [],
    frameImages: [],
    referenceVideoIds: [],
    referenceVideoPaths: [],
    referenceAudioPaths: [],
  });
});

test("buildVideoBody mapeia duration, resolution, quadros e referências para o corpo", () => {
  const body = buildVideoBody(
    {
      ...BASE,
      params: { aspectRatio: "9:16", duration: 8, resolution: "720p", negativePrompt: "tremido" },
    },
    fields({
      frameImages: ["data:image/webp;base64,BBBB", "data:image/jpeg;base64,CCCC"],
      referenceVideoIds: ["7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f"],
      referenceVideoPaths: ["u/references/v.mp4"],
      referenceAudioPaths: ["u/references/a.mp3"],
    }),
  );
  assert.deepStrictEqual(body, {
    projectId: PROJECT_ID,
    modelId: "bytedance:1@1",
    prompt: "uma raposa na neve",
    negativePrompt: "tremido",
    aspectRatio: "9:16",
    duration: 8,
    resolution: "720p",
    ignoreMissing: false,
    attachments: [],
    frameImages: ["data:image/webp;base64,BBBB", "data:image/jpeg;base64,CCCC"],
    referenceVideoIds: ["7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f"],
    referenceVideoPaths: ["u/references/v.mp4"],
    referenceAudioPaths: ["u/references/a.mp3"],
  });
});

test("checkParams recusa o parâmetro que não existe no tipo do modelo", () => {
  assert.deepStrictEqual(checkParams("image", { duration: 5 }), {
    ok: false,
    message: "params.duration só se aplica a modelos de vídeo.",
  });
  assert.deepStrictEqual(checkParams("image", { resolution: "720p" }), {
    ok: false,
    message: "params.resolution só se aplica a modelos de vídeo.",
  });
  assert.deepStrictEqual(checkParams("video", { quality: "2K" }), {
    ok: false,
    message: "params.quality só se aplica a modelos de imagem.",
  });
  assert.deepStrictEqual(checkParams("video", { count: 2 }), {
    ok: false,
    message: "params.count só se aplica a modelos de imagem.",
  });
});

test("checkParams aceita os parâmetros do tipo do modelo", () => {
  assert.deepStrictEqual(checkParams("image", { quality: "4K", count: 4, aspectRatio: "1:1" }), {
    ok: true,
  });
  assert.deepStrictEqual(checkParams("video", { duration: 5, resolution: "1080p", aspectRatio: "16:9" }), {
    ok: true,
  });
  assert.deepStrictEqual(checkParams("video"), { ok: true });
});

test("checkRefRoles aceita referências de imagem em modelo de imagem", () => {
  assert.deepStrictEqual(
    checkRefRoles(
      [
        { role: "reference", kind: "image" },
        { role: "reference", kind: "image" },
      ],
      "image",
    ),
    { ok: true },
  );
});

test("checkRefRoles recusa first em modelo de imagem", () => {
  assert.deepStrictEqual(checkRefRoles([{ role: "first", kind: "image" }], "image"), {
    ok: false,
    message: "Quadros first e last só existem em modelo de vídeo.",
  });
});

test("checkRefRoles recusa last sem first", () => {
  assert.deepStrictEqual(checkRefRoles([{ role: "last", kind: "image" }], "video"), {
    ok: false,
    message: "Quadro last exige um quadro first.",
  });
});

test("checkRefRoles recusa áudio como first", () => {
  assert.deepStrictEqual(checkRefRoles([{ role: "first", kind: "audio" }], "video"), {
    ok: false,
    message: "Quadro first precisa ser imagem.",
  });
});

test("checkRefRoles recusa vídeo como quadro last", () => {
  assert.deepStrictEqual(
    checkRefRoles(
      [
        { role: "first", kind: "image" },
        { role: "last", kind: "video" },
      ],
      "video",
    ),
    { ok: false, message: "Quadro last precisa ser imagem." },
  );
});

test("checkRefRoles aceita first e last de imagem em modelo de vídeo, em qualquer ordem da lista", () => {
  assert.deepStrictEqual(
    checkRefRoles(
      [
        { role: "last", kind: "image" },
        { role: "first", kind: "image" },
      ],
      "video",
    ),
    { ok: true },
  );
});

test("checkRefRoles recusa dois quadros first ou dois last", () => {
  const message = "Use no máximo um quadro first e um quadro last.";
  assert.deepStrictEqual(
    checkRefRoles(
      [
        { role: "first", kind: "image" },
        { role: "first", kind: "image" },
      ],
      "video",
    ),
    { ok: false, message },
  );
  assert.deepStrictEqual(
    checkRefRoles(
      [
        { role: "first", kind: "image" },
        { role: "last", kind: "image" },
        { role: "last", kind: "image" },
      ],
      "video",
    ),
    { ok: false, message },
  );
});

test("checkRefRoles recusa vídeo e áudio de referência em modelo de imagem", () => {
  const message = "Vídeo e áudio de referência só existem em modelo de vídeo.";
  assert.deepStrictEqual(checkRefRoles([{ role: "reference", kind: "video" }], "image"), {
    ok: false,
    message,
  });
  assert.deepStrictEqual(checkRefRoles([{ role: "reference", kind: "audio" }], "image"), {
    ok: false,
    message,
  });
});

test("checkRefRoles aceita vídeo e áudio de referência em modelo de vídeo", () => {
  assert.deepStrictEqual(
    checkRefRoles(
      [
        { role: "reference", kind: "video" },
        { role: "reference", kind: "audio" },
        { role: "reference", kind: "image" },
      ],
      "video",
    ),
    { ok: true },
  );
});

test("imageMimeFromPath lê a extensão do Storage e recusa o que não é imagem aceita", () => {
  assert.equal(imageMimeFromPath("u/p/a.png"), "image/png");
  assert.equal(imageMimeFromPath("u/p/a.jpg"), "image/jpeg");
  assert.equal(imageMimeFromPath("u/p/a.JPEG"), "image/jpeg");
  assert.equal(imageMimeFromPath("u/p/a.webp"), "image/webp");
  assert.equal(imageMimeFromPath("u/p/a.gif"), null);
  assert.equal(imageMimeFromPath("u/p/semextensao"), null);
  assert.equal(imageMimeFromPath("png"), null);
});

test("serviceErrorMessage junta error e detail como a ferramenta devolve ao cliente", () => {
  assert.equal(
    serviceErrorMessage({ error: "Falha na geração.", detail: "Saldo insuficiente." }),
    "Falha na geração.: Saldo insuficiente.",
  );
  assert.equal(serviceErrorMessage({ error: "Modelo não encontrado." }), "Modelo não encontrado.");
  assert.equal(serviceErrorMessage({ error: "Vazio", detail: "" }), "Vazio");
  assert.equal(serviceErrorMessage(null), "Falha na geração.");
  assert.equal(serviceErrorMessage({ error: 42 }), "Falha na geração.");
});

test("readGenerations lê a lista de imagem e a geração única de vídeo", () => {
  const image = { id: "g1", status: "generating" };
  const video = { id: "g2", status: "ready", videoUrl: "https://x" };
  assert.deepStrictEqual(readGenerations({ generations: [image, image] }), [image, image]);
  assert.deepStrictEqual(readGenerations({ generation: video }), [video]);
  assert.deepStrictEqual(readGenerations({ generations: [] }), []);
});

test("readGenerations recusa resposta fora da forma esperada, sem filtrar item a item", () => {
  assert.equal(readGenerations({ generations: [{ id: "g1", status: "generating" }, { id: 7 }] }), null);
  assert.equal(readGenerations({ generation: { status: "ready" } }), null);
  assert.equal(readGenerations({ error: "Falha" }), null);
  assert.equal(readGenerations("texto"), null);
});

test("readGeneration e isGenerating seguem o status da linha", () => {
  const item = { id: "g1", status: "generating" };
  assert.deepStrictEqual(readGeneration({ generation: item }), item);
  assert.equal(readGeneration({ ok: true }), null);
  assert.equal(isGenerating(item), true);
  assert.equal(isGenerating({ id: "g1", status: "ready" }), false);
  assert.equal(isGenerating({ id: "g1", status: "failed" }), false);
});
