import assert from "node:assert/strict";
import { test } from "node:test";

import { isProjectId, projectIdFromPath, projectPath } from "./project-routes.ts";

const ID = "3f2b8c1e-5a4d-4e7b-9c10-1a2b3c4d5e6f";

test("projectPath builds the project URL or the root", () => {
  assert.equal(projectPath(ID), `/projetos/${ID}`);
  assert.equal(projectPath(null), "/");
});

test("projectIdFromPath reads only valid project paths", () => {
  assert.equal(projectIdFromPath(`/projetos/${ID}`), ID);
  assert.equal(projectIdFromPath(`/projetos/${ID}/`), ID);
  assert.equal(projectIdFromPath("/projetos/abc"), null);
  assert.equal(projectIdFromPath(`/projetos/${ID}/x`), null);
  assert.equal(projectIdFromPath("/"), null);
});

test("isProjectId rejects non-uuid", () => {
  assert.equal(isProjectId(ID), true);
  assert.equal(isProjectId("../etc"), false);
});

import { tabFromPath, tabPath } from "./project-routes.ts";

test("tabFromPath maps section URLs and defaults to the studio", () => {
  assert.equal(tabFromPath("/galeria"), "gallery");
  assert.equal(tabFromPath("/elementos/"), "elements");
  assert.equal(tabFromPath("/favoritos"), "favorites");
  assert.equal(tabFromPath("/ajuda"), "help");
  assert.equal(tabFromPath("/"), "studio");
  assert.equal(tabFromPath(`/projetos/${ID}`), "studio");
});

test("tabPath is the inverse of tabFromPath", () => {
  for (const tab of ["studio", "gallery", "elements", "favorites", "help"] as const) {
    assert.equal(tabFromPath(tabPath(tab)), tab);
  }
});
