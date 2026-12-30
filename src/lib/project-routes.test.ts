import assert from "node:assert/strict";
import { test } from "node:test";

import { isProjectId, projectIdFromPath, projectPath } from "./project-routes.ts";

const ID = "3f2b8c1e-5a4d-4e7b-9c10-1a2b3c4d5e6f";

test("projectPath builds the project URL under /app or the app home", () => {
  assert.equal(projectPath(ID), `/app/projetos/${ID}`);
  assert.equal(projectPath(null), "/app");
});

test("projectIdFromPath reads only valid project paths under /app", () => {
  assert.equal(projectIdFromPath(`/app/projetos/${ID}`), ID);
  assert.equal(projectIdFromPath(`/app/projetos/${ID}/`), ID);
  assert.equal(projectIdFromPath("/app/projetos/abc"), null);
  assert.equal(projectIdFromPath(`/app/projetos/${ID}/x`), null);
  assert.equal(projectIdFromPath("/app"), null);
  assert.equal(projectIdFromPath("/"), null);
});

test("projectIdFromPath no longer reads the pre-/app project URL", () => {
  assert.equal(projectIdFromPath(`/projetos/${ID}`), null);
  assert.equal(projectIdFromPath(`/appprojetos/${ID}`), null);
});

test("isProjectId rejects non-uuid", () => {
  assert.equal(isProjectId(ID), true);
  assert.equal(isProjectId("../etc"), false);
});

import { tabFromPath, tabPath } from "./project-routes.ts";

test("tabFromPath maps section URLs under /app, the app home is home and a project is the studio", () => {
  assert.equal(tabFromPath("/app/galeria"), "gallery");
  assert.equal(tabFromPath("/app/elementos/"), "elements");
  assert.equal(tabFromPath("/app/skills"), "skills");
  assert.equal(tabFromPath("/app/skills/"), "skills");
  assert.equal(tabFromPath("/app/favoritos"), "favorites");
  assert.equal(tabFromPath("/app/ajuda"), "help");
  assert.equal(tabFromPath("/app"), "home");
  assert.equal(tabFromPath("/app/"), "home");
  assert.equal(tabFromPath(`/app/projetos/${ID}`), "studio");
  // A path that is neither a section nor a project falls back to the home page.
  assert.equal(tabFromPath("/app/qualquer-outra-coisa"), "home");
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
  // The studio is a project page: it has no URL of its own, so it goes to the app home.
  assert.equal(tabPath("studio"), "/app");
});
