// Drives refreshGeneration itself. The module imports "server-only", "next/server" and "@/" aliases,
// which `node --test` cannot resolve, so they are replaced by in-memory stubs through a resolve hook.
// Each test file runs in its own process, so the hook reaches no other test.

import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import test from "node:test";

type Hooks = {
  resolve(
    specifier: string,
    context: unknown,
    next: (specifier: string, context: unknown) => unknown,
  ): unknown;
  load(url: string, context: unknown, next: (url: string, context: unknown) => unknown): unknown;
};
// Not in the installed @types/node (20); the runtime that runs these .ts files has it.
const { registerHooks } = nodeModule as unknown as { registerHooks(hooks: Hooks): void };

const USER = "5f0c6a2e-1b7d-4c1a-9e2b-3d4f5a6b7c8d";
const ID = "7d8e9f00-1a2b-4c3d-8e4f-5a6b7c8d9e0f";
const TASK = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

const state = {
  row: {} as Record<string, unknown>,
  downloads: 0,
  uploads: [] as string[],
  removed: [] as string[],
  updates: 0,
};

function reset() {
  state.row = {
    id: ID,
    status: "generating",
    task_uuid: TASK,
    type: "image",
    project_id: "project",
    created_at: new Date().toISOString(),
    params: null,
  };
  state.downloads = 0;
  state.uploads = [];
  state.removed = [];
  state.updates = 0;
}

/** A query of the `generations` table: a select of the row, or a conditional update of it. */
function query() {
  let patch: Record<string, unknown> | null = null;
  const builder = {
    select: () => builder,
    eq: () => builder,
    update(values: Record<string, unknown>) {
      patch = values;
      return builder;
    },
    async maybeSingle() {
      if (!patch) return { data: { ...state.row }, error: null };
      if (state.row.status !== "generating") return { data: null, error: null };
      state.updates += 1;
      state.row = { ...state.row, ...patch };
      return { data: { ...state.row }, error: null };
    },
  };
  return builder;
}

/** What the Runware poll does before answering; a test replaces it to hold one poll back. */
let poll: () => Promise<void> = async () => {};

const stubs: Record<string, Record<string, unknown>> = {
  "server-only": {},
  "next/server": { NextResponse: Response },
  "@/i18n/server": { getLocale: async () => "pt-BR" },
  "@/lib/dal": { getRunwareKey: async () => ({ key: "test" }) },
  "@/lib/generations": {
    GENERATIONS_BUCKET: "generations",
    imageExtensionFromContentType: () => "png",
    isAllowedRunwareMediaUrl: () => true,
    paramsObject: () => null,
    referencePathsFromParams: () => [],
    signPaths: async () => ({}),
    signReferencePaths: async () => ({}),
    toGenerationItem: (row: Record<string, unknown>) => ({ ...row }),
  },
  "@/lib/media-storage": {
    readLimited: async () => {
      // Long enough for every concurrent poll to reach the download while this one is running.
      await new Promise((resolve) => setTimeout(resolve, 20));
      return new Uint8Array([1]);
    },
  },
  "@/lib/object-storage": {
    objectStorage: {
      from: () => ({
        upload: async (path: string) => {
          state.uploads.push(path);
          return { error: null };
        },
        remove: async (paths: string[]) => {
          state.removed.push(...paths);
          return { error: null };
        },
      }),
    },
  },
  "@/lib/runware/client": {
    RunwareApiError: class extends Error {},
    runwareFetch: async () => {
      await poll();
      return [{ taskUUID: TASK, imageURL: "https://im.runware.ai/a.png" }];
    },
  },
  "@/lib/supabase/admin": { createAdminClient: () => ({ from: () => query() }) },
  "@/lib/safe-log": { logError: () => {} },
};

(globalThis as { __pollStubs?: typeof stubs }).__pollStubs = stubs;

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/lib/services/generation-poll-single-flight") {
      return next("./generation-poll-single-flight.ts", context);
    }
    if (Object.hasOwn(stubs, specifier)) return { url: `stub:${specifier}`, shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.startsWith("stub:")) return next(url, context);
    const specifier = url.slice("stub:".length);
    const source = Object.keys(stubs[specifier])
      .map((name) => `export const ${name} = globalThis.__pollStubs[${JSON.stringify(specifier)}].${name};`)
      .join("\n");
    return { format: "module", source: source || "export {};", shortCircuit: true };
  },
});

globalThis.fetch = (async () => {
  state.downloads += 1;
  return new Response("x", { headers: { "content-type": "image/png" } });
}) as typeof fetch;

// The poll's upload timeout is a 30 s timer it never clears; unref it so the file ends with the tests.
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = ((handler: () => void, ms?: number) => {
  const timer = realSetTimeout(handler, ms);
  if ((ms ?? 0) >= 1000) timer.unref();
  return timer;
}) as unknown as typeof setTimeout;

const { refreshGeneration } = await import("./generation-poll.ts");

async function statuses(responses: Response[]): Promise<string[]> {
  return Promise.all(responses.map(async (response) => (await response.json()).generation.status));
}

test("refreshGeneration: concurrent polls of one generation share one download and upload", async () => {
  reset();
  // The upper-case id is the same row to Postgres, so it must join the same flight.
  const ids = [ID, ID, ID.toUpperCase(), ID, ID];
  const responses = await Promise.all(ids.map((id) => refreshGeneration(USER, id)));

  assert.deepEqual(await statuses(responses), Array(ids.length).fill("ready"));
  assert.equal(state.downloads, 1);
  assert.equal(state.uploads.length, 1);
  assert.equal(state.updates, 1);
  assert.deepEqual(state.removed, [], "the winner's object is kept");
});

test("refreshGeneration: a poll that read the row before it was finished downloads nothing", async () => {
  reset();
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let polls = 0;
  poll = async () => {
    polls += 1;
    if (polls === 1) await held;
  };

  // The first poll reads "generating" and waits on Runware while the second one finishes the row.
  const late = refreshGeneration(USER, ID);
  await refreshGeneration(USER, ID);
  release();
  const response = await late;
  poll = async () => {};

  assert.deepEqual(await statuses([response]), ["ready"]);
  assert.equal(state.downloads, 1);
  assert.equal(state.uploads.length, 1);
});
