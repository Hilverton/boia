import assert from "node:assert/strict";
import test from "node:test";

import type { GenerationItem } from "../types/index.ts";
import {
  DEFAULT_GALLERY_FILTERS,
  activeFilterCount,
  applyGalleryFilters,
  distinctModels,
  formatCreatedAt,
  formatDayKeyPt,
  localDayKey,
  periodBounds,
  shiftDayKey,
  type GalleryFilterState,
} from "./gallery-filters.ts";

// Local-time dates keep the day arithmetic the same in every time zone.
const NOW = new Date(2026, 11, 16, 15, 30); // 16/12/2026 15:30, local

function localIso(year: number, month: number, day: number, hour = 12, minute = 0): string {
  return new Date(year, month - 1, day, hour, minute).toISOString();
}

function item(overrides: Partial<GenerationItem> & { id: string }): GenerationItem {
  return {
    prompt: "um prompt",
    model: "GPT-Image-2.5 Flare",
    aspectRatio: "1:1",
    imageUrl: "/x.jpg",
    status: "ready",
    cost: 0.1,
    createdAt: localIso(2026, 12, 10),
    dimensions: "1024x1024",
    seed: 1,
    type: "image",
    ...overrides,
  };
}

function state(overrides: Partial<GalleryFilterState>): GalleryFilterState {
  return { ...DEFAULT_GALLERY_FILTERS, ...overrides };
}

function ids(items: GenerationItem[]): string[] {
  return items.map((g) => g.id);
}

test("the default state keeps every item", () => {
  const items = [
    item({ id: "a" }),
    item({ id: "b", type: "video", status: "failed" }),
    item({ id: "c", status: "generating", pending: true }),
  ];

  assert.deepEqual(ids(applyGalleryFilters(items, DEFAULT_GALLERY_FILTERS, NOW)), ["a", "b", "c"]);
  assert.equal(activeFilterCount(DEFAULT_GALLERY_FILTERS), 0);
});

test("the type filter keeps only the chosen media kind", () => {
  const items = [item({ id: "img" }), item({ id: "vid", type: "video" })];

  assert.deepEqual(ids(applyGalleryFilters(items, state({ type: "image" }), NOW)), ["img"]);
  assert.deepEqual(ids(applyGalleryFilters(items, state({ type: "video" }), NOW)), ["vid"]);
});

test("the audio type matches no generation today", () => {
  const items = [item({ id: "img" }), item({ id: "vid", type: "video" })];

  assert.deepEqual(ids(applyGalleryFilters(items, state({ type: "audio" }), NOW)), []);
});

test("the model filter matches the model key, falling back to the model name", () => {
  const items = [
    item({ id: "a", model: "Seedance 2.5", modelKey: "bytedance:seedance@2.5" }),
    item({ id: "b", model: "Sora 2" }),
    item({ id: "c", model: "Sora 2" }),
  ];

  assert.deepEqual(
    ids(applyGalleryFilters(items, state({ models: ["bytedance:seedance@2.5"] }), NOW)),
    ["a"],
  );
  assert.deepEqual(ids(applyGalleryFilters(items, state({ models: ["Sora 2"] }), NOW)), ["b", "c"]);
});

test("distinct models come from the items, keyed by modelKey ?? model", () => {
  const items = [
    item({ id: "a", model: "Sora 2" }),
    item({ id: "b", model: "Sora 2" }),
    item({ id: "c", model: "Kling 4", modelKey: "kling:4" }),
  ];

  assert.deepEqual(distinctModels(items), [
    { key: "kling:4", label: "Kling 4" },
    { key: "Sora 2", label: "Sora 2" },
  ]);
});

test("the today period keeps only items created today", () => {
  const items = [
    item({ id: "hoje", createdAt: localIso(2026, 12, 16, 0) }),
    item({ id: "ontem", createdAt: localIso(2026, 12, 15, 23) }),
  ];

  assert.deepEqual(ids(applyGalleryFilters(items, state({ period: "today" }), NOW)), ["hoje"]);
});

test("the 7-day period counts today and the six days before it", () => {
  const items = [
    item({ id: "dia-10", createdAt: localIso(2026, 12, 10) }),
    item({ id: "dia-9", createdAt: localIso(2026, 12, 9) }),
    item({ id: "dia-16", createdAt: localIso(2026, 12, 16) }),
  ];

  assert.deepEqual(ids(applyGalleryFilters(items, state({ period: "7d" }), NOW)), ["dia-10", "dia-16"]);
});

test("the 30-day period counts today and the 29 days before it", () => {
  const items = [
    item({ id: "dia-17", createdAt: localIso(2026, 11, 17) }),
    item({ id: "dia-16-nov", createdAt: localIso(2026, 11, 16) }),
  ];

  assert.deepEqual(ids(applyGalleryFilters(items, state({ period: "30d" }), NOW)), ["dia-17"]);
});

test("a custom range includes both its start and its end day", () => {
  const items = [
    item({ id: "antes", createdAt: localIso(2026, 12, 4, 23) }),
    item({ id: "inicio", createdAt: localIso(2026, 12, 5, 0) }),
    item({ id: "fim", createdAt: localIso(2026, 12, 10, 23, 59) }),
    item({ id: "depois", createdAt: localIso(2026, 12, 11, 0) }),
  ];
  const range = { start: "2026-12-05", end: "2026-12-10" };

  assert.deepEqual(
    ids(applyGalleryFilters(items, state({ period: "custom", customRange: range }), NOW)),
    ["inicio", "fim"],
  );
});

test("a custom range given backwards is read in order", () => {
  const items = [item({ id: "x", createdAt: localIso(2026, 12, 7) })];
  const backwards = { start: "2026-12-10", end: "2026-12-05" };

  assert.deepEqual(
    ids(applyGalleryFilters(items, state({ period: "custom", customRange: backwards }), NOW)),
    ["x"],
  );
});

test("a custom period without a range is unbounded", () => {
  assert.equal(periodBounds("custom", NOW, null), null);
});

test("the period bounds use local calendar days across a month boundary", () => {
  assert.deepEqual(periodBounds("7d", new Date(2026, 0, 3, 9), null), {
    start: "2025-12-28",
    end: "2026-01-03",
  });
  assert.equal(shiftDayKey("2026-03-01", -1), "2026-02-28");
  assert.equal(localDayKey(new Date(2026, 4, 9, 23, 59)), "2026-05-09");
});

test("the hide-failures switch removes failed generations only", () => {
  const items = [item({ id: "ok" }), item({ id: "falhou", status: "failed", error: "x" })];

  assert.deepEqual(ids(applyGalleryFilters(items, state({ hideFailed: false }), NOW)), ["ok", "falhou"]);
  assert.deepEqual(ids(applyGalleryFilters(items, state({ hideFailed: true }), NOW)), ["ok"]);
});

test("pending and generating items stay visible under every filter", () => {
  const busy = [
    item({ id: "pendente", status: "generating", pending: true, type: "video", model: "Sora 2" }),
    item({ id: "gerando", status: "generating", type: "video", model: "Sora 2" }),
  ];
  const strict = state({
    type: "audio",
    models: ["Outro"],
    period: "today",
    hideFailed: true,
    liked: true,
    downloaded: true,
    unseen: true,
  });

  assert.deepEqual(ids(applyGalleryFilters(busy, strict, NOW)), ["pendente", "gerando"]);
});

test("the activity flags combine with AND", () => {
  const items = [
    item({ id: "tudo", isFavorite: true, isDownloaded: true, isViewed: true }),
    item({ id: "curtido", isFavorite: true, isViewed: true }),
    item({ id: "baixado-nao-visto", isDownloaded: true, isViewed: false }),
    item({ id: "nada" }),
  ];

  assert.deepEqual(ids(applyGalleryFilters(items, state({ liked: true }), NOW)), ["tudo", "curtido"]);
  assert.deepEqual(
    ids(applyGalleryFilters(items, state({ liked: true, downloaded: true }), NOW)),
    ["tudo"],
  );
  assert.deepEqual(ids(applyGalleryFilters(items, state({ unseen: true }), NOW)), [
    "baixado-nao-visto",
    "nada",
  ]);
  assert.deepEqual(
    ids(applyGalleryFilters(items, state({ downloaded: true, unseen: true }), NOW)),
    ["baixado-nao-visto"],
  );
});

test("an item with no date is hidden by a period filter", () => {
  const items = [item({ id: "sem-data", createdAt: "Agora mesmo" })];

  assert.deepEqual(ids(applyGalleryFilters(items, state({ period: "7d" }), NOW)), []);
  assert.deepEqual(ids(applyGalleryFilters(items, state({ period: "all" }), NOW)), ["sem-data"]);
});

test("the active filter count counts each facet once", () => {
  assert.equal(
    activeFilterCount(
      state({
        type: "video",
        models: ["a", "b"],
        period: "30d",
        hideFailed: true,
        liked: true,
        downloaded: true,
        unseen: true,
      }),
    ),
    7,
  );
  assert.equal(activeFilterCount(state({ period: "custom", customRange: null })), 1);
});

test("a stored createdAt is shown formatted, and text that is not a date is kept", () => {
  assert.equal(formatCreatedAt("Agora mesmo"), "Agora mesmo");
  assert.notEqual(formatCreatedAt(localIso(2026, 12, 16)), localIso(2026, 12, 16));
  assert.equal(formatDayKeyPt("2026-12-05"), "05/12/2026");
});
