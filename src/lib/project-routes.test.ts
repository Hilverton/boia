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

test("tabFromPath maps section URLs, the root is home and a project is the studio", () => {
  assert.equal(tabFromPath("/galeria"), "gallery");
  assert.equal(tabFromPath("/elementos/"), "elements");
  assert.equal(tabFromPath("/skills"), "skills");
  assert.equal(tabFromPath("/skills/"), "skills");
  assert.equal(tabFromPath("/favoritos"), "favorites");
  assert.equal(tabFromPath("/ajuda"), "help");
  assert.equal(tabFromPath("/"), "home");
  assert.equal(tabFromPath(`/projetos/${ID}`), "studio");
  // A path that is neither a section nor a project falls back to the home page.
  assert.equal(tabFromPath("/qualquer-outra-coisa"), "home");
});

test("tabPath is the inverse of tabFromPath for the tabs that own a URL", () => {
  for (const tab of [
    "home",
    "gallery",
    "elements",
    "skills",
    "favorites",
    "help",
  ] as const) {
    assert.equal(tabFromPath(tabPath(tab)), tab);
  }
  // The studio is a project page: it has no URL of its own, so it goes to the root.
  assert.equal(tabPath("studio"), "/");
});
