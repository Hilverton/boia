import assert from "node:assert/strict";
import test from "node:test";

import {
  MIGRATED_BUCKETS,
  collectSourceObjects,
  emptyTally,
  exitCodeFor,
  formatTally,
  parseMigrateArgs,
  planCopy,
  type ListFolder,
  type SourceObject,
  type SupabaseListEntry,
} from "./storage-migration.ts";

const USER = "11111111-2222-4333-8444-555555555555";

/** A fake Supabase tree: folder name -> entries. Folders are `{ name, id: null }`. */
function fakeList(tree: Record<string, SupabaseListEntry[]>, options: { cap?: number } = {}): ListFolder {
  return async (folder, page) => {
    const all = tree[folder] ?? [];
    // A server that caps the page size: it returns fewer rows than asked for.
    const rows = all.slice(page.offset, page.offset + Math.min(page.limit, options.cap ?? page.limit));
    return { data: rows, error: null };
  };
}

const file = (name: string, size: number, mimetype = "image/png"): SupabaseListEntry => ({
  name,
  id: `id-${name}`,
  metadata: { size, mimetype },
});
const folder = (name: string): SupabaseListEntry => ({ name, id: null, metadata: null });

test("MIGRATED_BUCKETS: the five buckets of the app, avatars included", () => {
  assert.deepEqual([...MIGRATED_BUCKETS].sort(), ["avatars", "elements", "generations", "skills", "uploads"]);
});

test("collectSourceObjects: walks folders recursively and keeps size and MIME type", async () => {
  const tree = {
    "": [folder(USER), file("root.png", 3)],
    [USER]: [file("a.png", 10), folder("refs")],
    [`${USER}/refs`]: [file("b.mp3", 20, "audio/mpeg")],
  };
  const objects = await collectSourceObjects("generations", fakeList(tree));
  assert.deepEqual(
    objects.map((object) => [object.path, object.size, object.contentType]).sort(),
    [
      ["root.png", 3, "image/png"],
      [`${USER}/a.png`, 10, "image/png"],
      [`${USER}/refs/b.mp3`, 20, "audio/mpeg"],
    ].sort(),
  );
  assert.ok(objects.every((object) => object.bucket === "generations"));
});

test("collectSourceObjects: pages are followed to the end, even when the server caps each page", async () => {
  const rows = Array.from({ length: 7 }, (_, index) => file(`f${index}.png`, index + 1));
  const objects = await collectSourceObjects("elements", fakeList({ "": rows }, { cap: 2 }), 5);
  assert.equal(objects.length, 7);
  assert.deepEqual(new Set(objects.map((object) => object.path)).size, 7);
});

test("collectSourceObjects: a listing error throws, so a partial walk is never reported as complete", async () => {
  // The root answers one folder on its first page and nothing after; the folder then fails.
  const failing: ListFolder = async (folderName, page) => {
    if (folderName !== "") return { data: null, error: new Error("boom") };
    return { data: page.offset === 0 ? [folder(USER)] : [], error: null };
  };
  await assert.rejects(collectSourceObjects("skills", failing), /falha ao listar skills/);
});

test("collectSourceObjects: a missing size is NaN, never 0", async () => {
  const tree = { "": [{ name: "x.png", id: "1", metadata: { size: null, mimetype: "image/png" } }] };
  const [object] = await collectSourceObjects("uploads", fakeList(tree));
  assert.ok(Number.isNaN(object.size));
  assert.equal(planCopy(object, null).action, "refuse");
});

const SOURCE: SourceObject = { bucket: "elements", path: `${USER}/e/a.png`, size: 1000, contentType: "image/png" };

test("planCopy: copies what R2 does not have yet", () => {
  assert.deepEqual(planCopy(SOURCE, null), { action: "copy" });
});

test("planCopy: skips what R2 already holds with the same size (re-runnable)", () => {
  assert.equal(planCopy(SOURCE, { size: 1000 }).action, "skip");
});

test("planCopy: an object of another size under the same key is a conflict, never an overwrite", () => {
  assert.equal(planCopy(SOURCE, { size: 999 }).action, "conflict");
});

test("planCopy: the bucket's limits refuse the object before anything else is compared", () => {
  const tooBig: SourceObject = { ...SOURCE, size: 10 * 1024 * 1024 + 1 };
  assert.equal(planCopy(tooBig, null).action, "refuse");
  assert.equal(planCopy(tooBig, { size: tooBig.size }).action, "refuse");
  const wrongMime: SourceObject = { ...SOURCE, contentType: "image/gif" };
  assert.equal(planCopy(wrongMime, null).action, "refuse");
  const noMime: SourceObject = { ...SOURCE, contentType: undefined };
  assert.equal(planCopy(noMime, null).action, "refuse");
  const audioInGenerations: SourceObject = { ...SOURCE, bucket: "generations", contentType: "audio/mpeg" };
  assert.equal(planCopy(audioInGenerations, null).action, "copy");
  assert.equal(planCopy({ ...audioInGenerations, bucket: "elements" }, null).action, "refuse");
});

test("planCopy: a source size that is not a finite number is refused", () => {
  for (const size of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
    assert.equal(planCopy({ ...SOURCE, size }, null).action, "refuse", String(size));
  }
});

test("parseMigrateArgs: nothing means simulate, --apply writes, anything else is refused", () => {
  assert.deepEqual(parseMigrateArgs([]), { apply: false });
  assert.deepEqual(parseMigrateArgs(["--apply"]), { apply: true });
  for (const argv of [["--dry-run"], ["--apply", "extra"], ["--delete"], ["--apply=true"]]) {
    assert.throws(() => parseMigrateArgs(argv), /argumento desconhecido/, argv.join(" "));
  }
});

test("exitCodeFor: any conflict, refusal or failure is non-zero; a clean run is zero", () => {
  const clean = [emptyTally("elements"), { ...emptyTally("uploads"), planned: 2, skipped: 5 }];
  assert.equal(exitCodeFor(clean), 0);
  for (const key of ["conflicts", "refused", "failed"] as const) {
    const tally = { ...emptyTally("skills"), [key]: 1 };
    assert.equal(exitCodeFor([...clean, tally]), 1, key);
  }
});

test("formatTally: one line with every count", () => {
  const line = formatTally({ ...emptyTally("avatars"), planned: 1, copied: 2, skipped: 3, conflicts: 4, refused: 5, failed: 6 });
  assert.equal(
    line,
    "avatars: 1 a copiar, 2 copiados, 3 já no R2, 4 conflitos, 5 recusados pelos limites, 6 falhas",
  );
});
