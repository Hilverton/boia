import assert from "node:assert/strict";
import { test } from "node:test";

import type { UiModel } from "../../runware/model-adapter.ts";
import type { RunwareModel } from "../../../types/index.ts";

import {
  checkAssetScope,
  checkScopeProject,
  elementTagsOf,
  filterModels,
  mapInBatches,
  mergeNewestFirst,
  mergeResolutions,
  MODEL_STATUSES,
  missingTagsOf,
  nextWaitDelay,
  parsePage,
  resolveAssetScope,
  selectModels,
  toUploadAsset,
  uniqueIds,
} from "./pure.ts";

/** Catálogo falso com um modelo de cada status, mais uma entrada de tipo `other` (descartada). */
const FAKE_CATALOG: RunwareModel[] = [
  { id: "img-live", air: "a:1@1", name: "Live Image", status: "live", capabilities: ["text-to-image"], creator: "Acme", outputKind: "image" },
  { id: "vid-live", air: "a:2@1", name: "Live Video", status: "live", capabilities: ["text-to-video"], creator: "Acme", outputKind: "video" },
  { id: "img-old", air: "a:3@1", name: "Old Image", status: "deprecated", capabilities: ["text-to-image"], outputKind: "image" },
  { id: "vid-soon", air: "a:4@1", name: "Soon Video", status: "coming-soon", capabilities: ["text-to-video"], outputKind: "video" },
  { id: "audio-live", air: "a:5@1", name: "Live Audio", status: "live", capabilities: ["text-to-audio"], outputKind: "other" },
];

/** Espera `ms` e devolve `value`: usado para observar quantas chamadas estão em voo ao mesmo tempo. */
function delayed<T>(value: T, ms: number): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms));
}

const MODELS: UiModel[] = [
  { id: "bytedance:1@1", air: "a", name: "Seedream Pro", creator: "ByteDance", type: "image", capabilities: [] },
  { id: "kling:2@1", air: "b", name: "Kling Video", creator: "Kuaishou", type: "video", capabilities: [] },
  { id: "flux-dev", air: "c", name: "FLUX Dev", creator: "BFL", type: "image", capabilities: [] },
];

test("parsePage usa limit 50 e offset 0 por padrão", () => {
  assert.deepEqual(parsePage({}, 100), { ok: true, limit: 50, offset: 0 });
});

test("parsePage aceita limit na faixa e offset válido", () => {
  assert.deepEqual(parsePage({ limit: 100, offset: 20 }, 100), { ok: true, limit: 100, offset: 20 });
  assert.deepEqual(parsePage({ limit: 1, offset: 0 }, 100), { ok: true, limit: 1, offset: 0 });
});

test("parsePage rejeita limit fora da faixa", () => {
  for (const limit of [0, -1, 101, 1.5, Number.NaN]) {
    assert.equal(parsePage({ limit }, 100).ok, false, `limit ${limit}`);
  }
});

test("parsePage respeita o máximo de cada ferramenta (list_assets usa 50)", () => {
  assert.equal(parsePage({ limit: 51 }, 50).ok, false);
  assert.equal(parsePage({ limit: 50 }, 50).ok, true);
});

test("parsePage rejeita offset negativo ou não inteiro", () => {
  for (const offset of [-1, 0.5]) {
    assert.equal(parsePage({ offset }, 100).ok, false, `offset ${offset}`);
  }
});

test("filterModels por tipo exclui o outro tipo", () => {
  assert.deepEqual(
    filterModels(MODELS, { type: "video" }).map((m) => m.id),
    ["kling:2@1"],
  );
  assert.equal(filterModels(MODELS, { type: "image" }).length, 2);
});

test("filterModels por query casa nome e id, sem diferenciar maiúsculas", () => {
  assert.deepEqual(filterModels(MODELS, { query: "  FLUX " }).map((m) => m.id), ["flux-dev"]);
  assert.deepEqual(filterModels(MODELS, { query: "kling:2" }).map((m) => m.id), ["kling:2@1"]);
});

test("filterModels com query vazia ou só espaços não filtra", () => {
  assert.equal(filterModels(MODELS, { query: "   " }).length, MODELS.length);
  assert.equal(filterModels(MODELS, {}).length, MODELS.length);
});

test("filterModels combina tipo e query", () => {
  assert.deepEqual(
    filterModels(MODELS, { type: "image", query: "video" }).map((m) => m.id),
    [],
  );
});

test("checkAssetScope aceita ausente, gallery, uploads e all", () => {
  assert.deepEqual(checkAssetScope(undefined), { ok: true });
  for (const scope of ["gallery", "uploads", "all"]) {
    assert.deepEqual(checkAssetScope(scope), { ok: true }, scope);
  }
});

test("checkAssetScope rejeita outros valores (inclusive maiúsculas) com mensagem que cita os três", () => {
  for (const scope of ["GALLERY", "Uploads", "favorites", ""]) {
    const result = checkAssetScope(scope);
    assert.equal(result.ok, false, scope);
    if (!result.ok) {
      assert.match(result.message, /gallery/);
      assert.match(result.message, /uploads/);
      assert.match(result.message, /all/);
      assert.match(result.message, new RegExp(scope));
    }
  }
});

test("resolveAssetScope usa gallery quando o escopo é ausente", () => {
  assert.equal(resolveAssetScope(undefined), "gallery");
  assert.equal(resolveAssetScope("uploads"), "uploads");
  assert.equal(resolveAssetScope("all"), "all");
});

test("checkScopeProject recusa projectId com uploads e all, e aceita com gallery ou sem projeto", () => {
  const project = "44444444-4444-4444-8444-444444444444";
  assert.deepEqual(checkScopeProject("gallery", project), { ok: true });
  assert.deepEqual(checkScopeProject("uploads", undefined), { ok: true });
  assert.deepEqual(checkScopeProject("all", undefined), { ok: true });
  for (const scope of ["uploads", "all"] as const) {
    const result = checkScopeProject(scope, project);
    assert.equal(result.ok, false, scope);
    if (!result.ok) assert.match(result.message, /projet/);
  }
});

test("mergeNewestFirst ordena por data desc e mantém a ordem de entrada nos empates", () => {
  const gallery = [
    { id: "g1", createdAt: "2026-12-22T10:00:00.000Z" },
    { id: "g2", createdAt: "2026-12-20T10:00:00.000Z" },
  ];
  const uploads = [
    { id: "u1", createdAt: "2026-12-21T10:00:00.000Z" },
    { id: "u2", createdAt: "2026-12-22T10:00:00.000Z" },
    { id: "u3", createdAt: "not a date" },
  ];
  assert.deepEqual(
    mergeNewestFirst(gallery, uploads).map((item) => item.id),
    ["g1", "u2", "u1", "g2", "u3"],
  );
  assert.deepEqual(mergeNewestFirst([], []), []);
});

test("toUploadAsset troca id por assetId e só põe durationSeconds quando existe", () => {
  const base = {
    id: "55555555-5555-4555-8555-555555555555",
    kind: "video" as const,
    label: "Clipe",
    url: "https://signed.example/x",
    mimeType: "video/mp4",
    createdAt: "2026-12-22T10:00:00.000Z",
  };
  assert.deepEqual(toUploadAsset(base), {
    assetId: base.id,
    kind: "video",
    label: "Clipe",
    url: base.url,
    mimeType: "video/mp4",
    createdAt: base.createdAt,
  });
  assert.equal("id" in toUploadAsset(base), false);
  assert.equal(toUploadAsset({ ...base, durationSeconds: 3.5 }).durationSeconds, 3.5);
});

test("nextWaitDelay espera 4 s enquanto o total não passa de 50 s", () => {
  assert.equal(nextWaitDelay(0), 4_000);
  assert.equal(nextWaitDelay(46_000), 4_000);
  assert.equal(nextWaitDelay(46_001), null);
  assert.equal(nextWaitDelay(50_000), null);
});

test("mergeResolutions remove repetidos e vazios, mantendo a ordem", () => {
  assert.deepEqual(
    mergeResolutions(["720p", "1080p"], ["1080p", "", "480p"]),
    ["720p", "1080p", "480p"],
  );
  assert.deepEqual(mergeResolutions([], []), []);
});

test("uniqueIds mantém a primeira ocorrência", () => {
  assert.deepEqual(uniqueIds(["a", "b", "a"]), ["a", "b"]);
});

test("MODEL_STATUSES é o mesmo conjunto da rota de modelos", () => {
  assert.deepEqual([...MODEL_STATUSES], ["live", "deprecated", "coming-soon", "all"]);
});

test("selectModels sem status mostra só live (padrão)", () => {
  const ids = selectModels(FAKE_CATALOG, {}).map((m) => m.id);
  assert.deepEqual(ids, ["img-live", "vid-live"]);
  assert.ok(!ids.includes("img-old"), "deprecated não pode aparecer");
  assert.ok(!ids.includes("vid-soon"), "coming-soon não pode aparecer");
});

test("selectModels com status explícito pega só aquele status", () => {
  assert.deepEqual(selectModels(FAKE_CATALOG, { status: "deprecated" }).map((m) => m.id), ["img-old"]);
  assert.deepEqual(selectModels(FAKE_CATALOG, { status: "coming-soon" }).map((m) => m.id), ["vid-soon"]);
});

test("selectModels com status all inclui todos os status, sem tipo other", () => {
  assert.deepEqual(
    selectModels(FAKE_CATALOG, { status: "all" }).map((m) => m.id),
    ["img-live", "vid-live", "img-old", "vid-soon"],
  );
});

test("selectModels: total conta só live quando combinado com type e query", () => {
  const onlyVideo = selectModels(FAKE_CATALOG, { type: "video" });
  assert.deepEqual(onlyVideo.map((m) => m.id), ["vid-live"]);
  assert.equal(selectModels(FAKE_CATALOG, { query: "old" }).length, 0);
});

test("mapInBatches limita a 10 chamadas em voo e preserva a ordem", async () => {
  const items = Array.from({ length: 25 }, (_, i) => i);
  let inFlight = 0;
  let maxInFlight = 0;
  const results = await mapInBatches(items, 10, async (item) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      return await delayed(item * 2, 5);
    } finally {
      inFlight -= 1;
    }
  });
  assert.equal(maxInFlight, 10, "lote de 10 deve chegar a 10 concorrentes e não passar disso");
  assert.deepEqual(results, items.map((i) => i * 2));
});

test("mapInBatches com lote maior que a lista roda tudo de uma vez e mantém a ordem", async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const results = await mapInBatches([1, 2, 3], 10, async (item) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await delayed(null, 5);
    inFlight -= 1;
    return item;
  });
  assert.equal(maxInFlight, 3);
  assert.deepEqual(results, [1, 2, 3]);
});

test("mapInBatches com lista vazia devolve lista vazia", async () => {
  assert.deepEqual(await mapInBatches([], 10, async () => 1), []);
});

test("mapInBatches rejeita tamanho de lote inválido", async () => {
  for (const size of [0, -1, 1.5]) {
    await assert.rejects(mapInBatches([1], size, async (x) => x), RangeError, `size ${size}`);
  }
});

test("elementTagsOf extrai as @tags na ordem do prompt, sem repetir e sem e-mail", () => {
  assert.deepEqual(elementTagsOf("Use @ana e @bob, depois @ana de novo; mande para x@mail.com"), [
    "ana",
    "bob",
  ]);
});

test("elementTagsOf sem anexos: @image1 e @video2 são tags de elemento, não mídia", () => {
  assert.deepEqual(elementTagsOf("@image1 com @video2"), ["image1", "video2"]);
});

test("elementTagsOf sem @tag devolve lista vazia", () => {
  assert.deepEqual(elementTagsOf("uma praia ao pôr do sol"), []);
});

test("missingTagsOf: tag com elemento do usuário sai da lista; a inexistente fica, na ordem", () => {
  const tags = elementTagsOf("@bob conhece @ana e @carla");
  assert.deepEqual(missingTagsOf(tags, new Set(["ana"])), ["bob", "carla"]);
});

test("missingTagsOf compara exatamente, como a geração: caixa diferente não casa", () => {
  assert.deepEqual(missingTagsOf(["Ana"], new Set(["ana"])), ["Ana"]);
});

test("missingTagsOf sem tags, ou com todas existentes, devolve lista vazia", () => {
  assert.deepEqual(missingTagsOf([], new Set(["ana"])), []);
  assert.deepEqual(missingTagsOf(["ana"], new Set(["ana", "bob"])), []);
});
