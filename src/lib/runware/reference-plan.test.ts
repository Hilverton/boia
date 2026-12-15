import assert from "node:assert/strict";
import test from "node:test";

import {
  planReferences,
  type CandidateElement,
  type CandidateImage,
} from "./reference-plan.ts";

function image(id: string, sortOrder: number, isCover = false): CandidateImage {
  return {
    id,
    url: `https://cdn.test/${id}.png`,
    path: `user-1/e1/${id}.png`,
    sortOrder,
    isCover,
  };
}

function element(
  id: string,
  handle: string,
  images: CandidateImage[],
  kind: CandidateElement["kind"] = "personagem",
): CandidateElement {
  return { id, handle, kind, images };
}

test("planReferences: one element with three images", () => {
  const plan = planReferences({
    handles: ["Chris-Kratt"],
    candidates: [
      element("e1", "Chris-Kratt", [
        image("i1", 0),
        image("i2", 1),
        image("i3", 2),
      ]),
    ],
    maxItems: null,
  });

  assert.deepEqual(plan.urls, [
    "https://cdn.test/i1.png",
    "https://cdn.test/i2.png",
    "https://cdn.test/i3.png",
  ]);
  assert.equal(plan.refs.length, 1);
  assert.equal(plan.refs[0].handle, "Chris-Kratt");
  assert.equal(plan.refs[0].kind, "personagem");
  assert.equal(plan.refs[0].firstIndex, 1);
  assert.equal(plan.refs[0].imageCount, 3);
  assert.deepEqual(plan.missing, []);
  assert.deepEqual(plan.noImages, []);
  assert.deepEqual(plan.dropped, []);
  assert.equal(plan.truncated, false);
});

test("planReferences: two elements keep their prompt order and index the second at 4", () => {
  const plan = planReferences({
    handles: ["A", "B"],
    candidates: [
      element("e1", "A", [image("i1", 0), image("i2", 1), image("i3", 2)]),
      element("e2", "B", [image("i4", 0)]),
    ],
    maxItems: null,
  });

  assert.equal(plan.refs.length, 2);
  assert.equal(plan.refs[0].handle, "A");
  assert.equal(plan.refs[0].firstIndex, 1);
  assert.equal(plan.refs[0].imageCount, 3);
  assert.equal(plan.refs[1].handle, "B");
  assert.equal(plan.refs[1].firstIndex, 4);
  assert.equal(plan.refs[1].imageCount, 1);
  assert.deepEqual(plan.urls, [
    "https://cdn.test/i1.png",
    "https://cdn.test/i2.png",
    "https://cdn.test/i3.png",
    "https://cdn.test/i4.png",
  ]);
});

test("planReferences: the cover comes first even with a higher sort order", () => {
  const plan = planReferences({
    handles: ["A"],
    candidates: [
      element("e1", "A", [
        image("i1", 0),
        image("cover", 9, true),
        image("i2", 1),
      ]),
    ],
    maxItems: null,
  });

  assert.deepEqual(plan.urls, [
    "https://cdn.test/cover.png",
    "https://cdn.test/i1.png",
    "https://cdn.test/i2.png",
  ]);
});

test("planReferences: ties on sort order are broken by id", () => {
  const plan = planReferences({
    handles: ["A"],
    candidates: [
      element("e1", "A", [image("z", 1), image("a", 1)]),
    ],
    maxItems: null,
  });

  assert.deepEqual(plan.urls, [
    "https://cdn.test/a.png",
    "https://cdn.test/z.png",
  ]);
});

test("planReferences: a handle without a candidate goes to missing", () => {
  const plan = planReferences({
    handles: ["A", "Fantasma"],
    candidates: [element("e1", "A", [image("i1", 0)])],
    maxItems: null,
  });

  assert.deepEqual(plan.missing, ["Fantasma"]);
  assert.equal(plan.refs.length, 1);
  assert.deepEqual(plan.urls, ["https://cdn.test/i1.png"]);
});

test("planReferences: an element without images goes to noImages", () => {
  const plan = planReferences({
    handles: ["Vazio"],
    candidates: [element("e1", "Vazio", [])],
    maxItems: null,
  });

  assert.deepEqual(plan.noImages, ["Vazio"]);
  assert.deepEqual(plan.missing, []);
  assert.deepEqual(plan.dropped, []);
  assert.equal(plan.refs.length, 0);
  assert.deepEqual(plan.urls, []);
  assert.equal(plan.truncated, false);
});

test("planReferences: a partial cut by maxItems truncates the element", () => {
  const plan = planReferences({
    handles: ["A"],
    candidates: [
      element("e1", "A", [image("i1", 0), image("i2", 1), image("i3", 2)]),
    ],
    maxItems: 2,
  });

  assert.equal(plan.urls.length, 2);
  assert.equal(plan.refs[0].imageCount, 2);
  assert.equal(plan.refs[0].firstIndex, 1);
  assert.equal(plan.truncated, true);
  assert.deepEqual(plan.dropped, []);
});

test("planReferences: an element fully outside the capacity goes to dropped", () => {
  const plan = planReferences({
    handles: ["A", "B"],
    candidates: [
      element("e1", "A", [image("i1", 0), image("i2", 1)]),
      element("e2", "B", [image("i3", 0)]),
    ],
    maxItems: 2,
  });

  assert.deepEqual(plan.dropped, ["B"]);
  assert.equal(plan.truncated, true);
  assert.equal(plan.refs.length, 1);
  assert.deepEqual(plan.urls, [
    "https://cdn.test/i1.png",
    "https://cdn.test/i2.png",
  ]);
});

test("planReferences: maxItems null means no limit", () => {
  const plan = planReferences({
    handles: ["A", "B"],
    candidates: [
      element("e1", "A", [image("i1", 0), image("i2", 1), image("i3", 2)]),
      element("e2", "B", [image("i4", 0), image("i5", 1)]),
    ],
    maxItems: null,
  });

  assert.equal(plan.urls.length, 5);
  assert.equal(plan.refs.length, 2);
  assert.equal(plan.refs[1].firstIndex, 4);
  assert.equal(plan.truncated, false);
  assert.deepEqual(plan.dropped, []);
});

test("planReferences: maxItems 0 drops every element with images", () => {
  const plan = planReferences({
    handles: ["A", "B"],
    candidates: [
      element("e1", "A", [image("i1", 0)]),
      element("e2", "B", [image("i2", 0)]),
    ],
    maxItems: 0,
  });

  assert.deepEqual(plan.dropped, ["A", "B"]);
  assert.equal(plan.truncated, true);
  assert.deepEqual(plan.urls, []);
  assert.equal(plan.refs.length, 0);
});

test("planReferences: empty handles produce an empty plan", () => {
  const plan = planReferences({
    handles: [],
    candidates: [element("e1", "A", [image("i1", 0)])],
    maxItems: null,
  });

  assert.deepEqual(plan.urls, []);
  assert.deepEqual(plan.refs, []);
  assert.deepEqual(plan.missing, []);
  assert.deepEqual(plan.noImages, []);
  assert.deepEqual(plan.dropped, []);
  assert.equal(plan.truncated, false);
});

test("planReferences: the handle match is case sensitive", () => {
  const plan = planReferences({
    handles: ["chris-kratt"],
    candidates: [element("e1", "Chris-Kratt", [image("i1", 0)])],
    maxItems: null,
  });

  assert.deepEqual(plan.missing, ["chris-kratt"]);
  assert.deepEqual(plan.urls, []);
});

test("planReferences: a candidate outside the handles is ignored", () => {
  const plan = planReferences({
    handles: ["A"],
    candidates: [
      element("e1", "A", [image("i1", 0)]),
      element("e2", "Outro", [image("i2", 0)]),
    ],
    maxItems: null,
  });

  assert.equal(plan.refs.length, 1);
  assert.deepEqual(plan.urls, ["https://cdn.test/i1.png"]);
  assert.deepEqual(plan.missing, []);
});

test("planReferences: the element kind is carried into the ref", () => {
  const plan = planReferences({
    handles: ["Cidade", "Chave"],
    candidates: [
      element("e1", "Cidade", [image("i1", 0)], "local"),
      element("e2", "Chave", [image("i2", 0)], "adereco"),
    ],
    maxItems: null,
  });

  assert.equal(plan.refs[0].kind, "local");
  assert.equal(plan.refs[1].kind, "adereco");
});
