import assert from "node:assert/strict";
import test from "node:test";

import type { ElementTag } from "@/types";

import {
  activeElementFilterCount,
  applyElementFilters,
  DEFAULT_ELEMENT_FILTERS,
  elementStatusOf,
  type ElementFilterState,
} from "./element-filters.ts";

const element = (overrides: Partial<ElementTag> = {}): ElementTag => ({
  id: "elem-1",
  name: "Tintin",
  triggerTag: "@Tintin",
  kind: "personagem",
  status: "Sem status",
  ...overrides,
});

const state = (patch: Partial<ElementFilterState> = {}): ElementFilterState => ({
  ...DEFAULT_ELEMENT_FILTERS,
  ...patch,
});

test("status filter includes the new review states and treats empty as Sem status", () => {
  const items = [
    element({ id: "a", status: "Precisa de revisão" }),
    element({ id: "b", status: "Rejeitado" }),
    element({ id: "c", status: "" }),
  ];
  assert.deepEqual(
    items.filter((item) => elementStatusOf(item) === "Precisa de revisão").map((item) => item.id),
    ["a"],
  );
  assert.deepEqual(
    applyElementFilters(items, state({ status: "Rejeitado" }), "").map((item) => item.id),
    ["b"],
  );
  assert.deepEqual(
    applyElementFilters(items, state({ status: "Sem status" }), "").map((item) => item.id),
    ["c"],
  );
});

test("kind, project and search filters combine", () => {
  const items = [
    element({ id: "a", kind: "personagem", projectIds: ["p1"] }),
    element({ id: "b", kind: "local", projectIds: ["p1"], name: "Casa" }),
    element({ id: "c", kind: "personagem", projectIds: ["p2"], triggerTag: "@Tintin2" }),
  ];
  assert.deepEqual(
    applyElementFilters(items, state({ kind: "personagem", projectId: "p1" }), "").map((item) => item.id),
    ["a"],
  );
  assert.deepEqual(
    applyElementFilters(items, state({ kind: "personagem" }), "tintin").map((item) => item.id),
    ["a", "c"],
  );
  assert.deepEqual(
    applyElementFilters(items, state({ projectId: "p2" }), "@tintin2").map((item) => item.id),
    ["c"],
  );
});

test("active filter count counts each applied facet", () => {
  assert.equal(activeElementFilterCount(DEFAULT_ELEMENT_FILTERS), 0);
  assert.equal(
    activeElementFilterCount(state({ kind: "local", status: "aprovado", projectId: "p1" })),
    3,
  );
});
