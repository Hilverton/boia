import assert from "node:assert/strict";
import test from "node:test";

import {
  DELETE_BATCH_SIZE,
  KNOWN_BUCKETS,
  MIN_AGE_HOURS,
  collectJsonStrings,
  findOrphans,
  parseCliArgs,
  planDeletion,
  type DeletionBatch,
  type StoredObject,
} from "./storage-orphans.ts";

const NOW = new Date("2026-12-15T12:00:00Z");
const HOUR_MS = 3_600_000;

function ago(hours: number): Date {
  return new Date(NOW.getTime() - hours * HOUR_MS);
}

function stored(bucket: string, path: string, createdAt: Date): StoredObject {
  return { bucket, path, createdAt };
}

function aged(bucket: string, path: string, hoursAgo: number): StoredObject {
  return stored(bucket, path, ago(hoursAgo));
}

function refs(byBucket: Record<string, string[]>): Map<string, Set<string>> {
  return new Map(Object.entries(byBucket).map(([bucket, paths]) => [bucket, new Set(paths)]));
}

function find(
  objects: StoredObject[],
  referenced: Map<string, Set<string>> = new Map(),
  minAgeHours: number = MIN_AGE_HOURS,
) {
  return findOrphans({ objects, referenced, now: NOW, minAgeHours });
}

/** Simulates a completed (or partially completed) removal of the planned batches. */
function removeBatches(objects: StoredObject[], batches: DeletionBatch[]): StoredObject[] {
  const removed = new Set(batches.flatMap((batch) => batch.paths.map((path) => `${batch.bucket}/${path}`)));
  return objects.filter((object) => !removed.has(`${object.bucket}/${object.path}`));
}

test("findOrphans: a referenced object is never an orphan, however old", () => {
  const objects = [aged("generations", "u1/a.png", 500)];
  assert.deepEqual(find(objects, refs({ generations: ["u1/a.png"] })), []);
});

test("findOrphans: an unreferenced object 25 h old is an orphan", () => {
  const objects = [aged("generations", "u1/b.png", 25)];
  assert.deepEqual(find(objects), [
    { bucket: "generations", path: "u1/b.png", ageHours: 25 },
  ]);
});

test("findOrphans: an unreferenced object 23 h old is not an orphan yet", () => {
  const objects = [aged("generations", "u1/c.png", 23)];
  assert.deepEqual(find(objects), []);
});

test("findOrphans: the age must be strictly greater than the minimum", () => {
  const exactlyMin = stored("elements", "u1/e/exact.png", new Date(NOW.getTime() - MIN_AGE_HOURS * HOUR_MS));
  const oneMsOver = stored(
    "elements",
    "u1/e/over.png",
    new Date(NOW.getTime() - MIN_AGE_HOURS * HOUR_MS - 1),
  );
  assert.deepEqual(find([exactlyMin]), []);
  assert.deepEqual(find([oneMsOver]).map((orphan) => orphan.path), ["u1/e/over.png"]);
});

test("collectJsonStrings: returns every string nested in a generation's params, in document order", () => {
  const params = {
    width: 512,
    references: [
      { label: "ref", kind: "image", origin: "attachment", path: "u1/references/r.png" },
      { label: "el", kind: "element", origin: "element", path: "u1/el9/e.png" },
    ],
    nested: { deep: [["u1/deep.png"]] },
    flag: true,
    missing: null,
  };
  assert.deepEqual(collectJsonStrings(params), [
    "ref",
    "image",
    "attachment",
    "u1/references/r.png",
    "el",
    "element",
    "element",
    "u1/el9/e.png",
    "u1/deep.png",
  ]);
});

test("collectJsonStrings: yields nothing for null, undefined and non-string scalars", () => {
  assert.deepEqual(collectJsonStrings(null), []);
  assert.deepEqual(collectJsonStrings(undefined), []);
  assert.deepEqual(collectJsonStrings({ count: 2, enabled: false, none: null }), []);
});

test("collectJsonStrings: a reference kept in params protects its object from findOrphans", () => {
  const params = { references: [{ path: "u1/references/kept.png" }] };
  const objects = [
    aged("generations", "u1/references/kept.png", 30),
    aged("generations", "u1/references/dropped.png", 30),
  ];
  const referenced = refs({ generations: collectJsonStrings(params) });
  assert.deepEqual(
    find(objects, referenced).map((orphan) => orphan.path),
    ["u1/references/dropped.png"],
  );
});

test("findOrphans: a reference in another bucket does not protect an object at the same path", () => {
  const elementsObject = aged("elements", "u1/c.png", 48);
  assert.deepEqual(
    find([elementsObject], refs({ generations: ["u1/c.png"] })),
    [{ bucket: "elements", path: "u1/c.png", ageHours: 48 }],
  );

  const generationsObject = aged("generations", "u1/d.png", 48);
  assert.deepEqual(
    find([generationsObject], refs({ elements: ["u1/d.png"] })),
    [{ bucket: "generations", path: "u1/d.png", ageHours: 48 }],
  );
});

test("findOrphans: a reference in its own bucket protects the object", () => {
  const objects = [aged("elements", "u1/f/g.png", 48)];
  assert.deepEqual(find(objects, refs({ elements: ["u1/f/g.png"] })), []);
});

test("KNOWN_BUCKETS: inclui skills e uploads ao lado de generations e elements", () => {
  assert.deepEqual([...KNOWN_BUCKETS], ["generations", "elements", "skills", "uploads"]);
});

test("findOrphans: capa e material referenciados protegem objetos do bucket skills", () => {
  const cover = aged("skills", "u1/s1/cover-a.png", 48);
  const material = aged("skills", "u1/s1/b.png", 48);
  const loose = aged("skills", "u1/s1/orphan.png", 48);
  const referenced = refs({ skills: ["u1/s1/cover-a.png", "u1/s1/b.png"] });
  assert.deepEqual(find([cover, material, loose], referenced), [
    { bucket: "skills", path: "u1/s1/orphan.png", ageHours: 48 },
  ]);
});

test("findOrphans: upload persistente referenciado protege objeto do bucket uploads", () => {
  const kept = aged("uploads", "u1/persisted.png", 48);
  const loose = aged("uploads", "u1/orphan.png", 48);
  const referenced = refs({ uploads: ["u1/persisted.png"] });
  assert.deepEqual(find([kept, loose], referenced), [
    { bucket: "uploads", path: "u1/orphan.png", ageHours: 48 },
  ]);
});

test("findOrphans: referência em elements não protege objeto de mesmo path em skills", () => {
  const object = aged("skills", "u1/s1/a.png", 48);
  assert.deepEqual(
    find([object], refs({ elements: ["u1/s1/a.png"] })),
    [{ bucket: "skills", path: "u1/s1/a.png", ageHours: 48 }],
  );
});

test("findOrphans: a custom minimum age replaces the 24 h default", () => {
  const objects = [aged("generations", "u1/h.png", 25), aged("generations", "u1/i.png", 49)];
  assert.deepEqual(
    find(objects, new Map(), 48).map((orphan) => orphan.path),
    ["u1/i.png"],
  );
});

test("findOrphans: an object dated after now (clock behind) is never an orphan", () => {
  const slightlyFuture = stored("generations", "u1/j.png", new Date(NOW.getTime() + HOUR_MS));
  const farFuture = stored("generations", "u1/k.png", new Date(NOW.getTime() + 365 * 24 * HOUR_MS));
  assert.deepEqual(find([slightlyFuture, farFuture]), []);
  assert.deepEqual(find([slightlyFuture, farFuture], new Map(), 1), []);
});

test("findOrphans: an invalid creation date is never an orphan", () => {
  const unknownDate = stored("elements", "u1/l/m.png", new Date(Number.NaN));
  assert.deepEqual(find([unknownDate]), []);
});

test("findOrphans: rejects a minimum age that is not an integer of at least 1", () => {
  for (const minAgeHours of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => find([], new Map(), minAgeHours), RangeError, `minAgeHours=${minAgeHours}`);
  }
});

test("findOrphans: keeps the input order of the orphans it returns", () => {
  const objects = [
    aged("elements", "u1/n/1.png", 30),
    aged("generations", "u1/o.png", 30),
    aged("elements", "u1/n/2.png", 30),
  ];
  assert.deepEqual(
    find(objects).map((orphan) => `${orphan.bucket}/${orphan.path}`),
    ["elements/u1/n/1.png", "generations/u1/o.png", "elements/u1/n/2.png"],
  );
});

test("parseCliArgs: no flags means dry-run with the 24 h minimum", () => {
  assert.equal(MIN_AGE_HOURS, 24);
  assert.deepEqual(parseCliArgs([]), { apply: false, minAgeHours: 24 });
});

test("parseCliArgs: --apply enables deletion", () => {
  assert.deepEqual(parseCliArgs(["--apply"]), { apply: true, minAgeHours: 24 });
});

test("parseCliArgs: --min-age-hours takes a positive integer, with a space or an equals sign", () => {
  assert.deepEqual(parseCliArgs(["--min-age-hours", "48"]), { apply: false, minAgeHours: 48 });
  assert.deepEqual(parseCliArgs(["--min-age-hours=6", "--apply"]), { apply: true, minAgeHours: 6 });
});

test("parseCliArgs: rejects malformed minimum ages and unknown arguments", () => {
  const invalid = [
    ["--min-age-hours", "0"],
    ["--min-age-hours", "1.5"],
    ["--min-age-hours", "abc"],
    ["--min-age-hours", "-2"],
    ["--min-age-hours", "9007199254740993"],
    ["--min-age-hours"],
    ["--min-age-hours="],
    ["--dry-run"],
    ["extra-positional"],
  ];
  for (const argv of invalid) {
    assert.throws(() => parseCliArgs(argv), Error, argv.join(" "));
  }
});

test("planDeletion: without apply it plans no batch (dry-run)", () => {
  const orphans = find([aged("generations", "u1/p.png", 30), aged("elements", "u1/q/r.png", 30)]);
  assert.equal(orphans.length, 2);
  assert.deepEqual(planDeletion(orphans, { apply: false }), []);
});

test("planDeletion: with apply it plans one batch per bucket, grouped in first-seen order", () => {
  const orphans = find([
    aged("generations", "u1/s.png", 30),
    aged("elements", "u1/t/t.png", 30),
    aged("generations", "u1/u.png", 30),
  ]);
  assert.deepEqual(planDeletion(orphans, { apply: true }), [
    { bucket: "generations", paths: ["u1/s.png", "u1/u.png"] },
    { bucket: "elements", paths: ["u1/t/t.png"] },
  ]);
});

test("planDeletion: skills forma seu próprio lote, sem misturar com elements", () => {
  const orphans = find([
    aged("elements", "u1/e/keep.png", 30),
    aged("skills", "u1/s1/a.png", 30),
    aged("skills", "u1/s2/b.png", 30),
  ]);
  assert.deepEqual(planDeletion(orphans, { apply: true }), [
    { bucket: "elements", paths: ["u1/e/keep.png"] },
    { bucket: "skills", paths: ["u1/s1/a.png", "u1/s2/b.png"] },
  ]);
});

test("planDeletion: splits each bucket into batches of at most 100 paths", () => {
  assert.equal(DELETE_BATCH_SIZE, 100);
  const objects = Array.from({ length: 250 }, (_, index) => aged("generations", `u1/v/${index}.png`, 30));
  const batches = planDeletion(find(objects), { apply: true });
  assert.deepEqual(batches.map((batch) => batch.paths.length), [100, 100, 50]);
  assert.deepEqual(
    batches.flatMap((batch) => batch.paths),
    objects.map((object) => object.path),
  );
});

test("planDeletion: a finished run leaves nothing for the next pass (retry converges)", () => {
  const objects = [
    aged("generations", "u1/w1.png", 30),
    aged("elements", "u1/w2/w2.png", 30),
    aged("generations", "u1/w3.png", 2),
    aged("generations", "u1/w4.png", 30),
  ];
  const referenced = refs({ generations: ["u1/w4.png"] });

  const firstPass = planDeletion(find(objects, referenced), { apply: true });
  assert.deepEqual(firstPass.flatMap((batch) => batch.paths).sort(), ["u1/w1.png", "u1/w2/w2.png"].sort());

  const afterRun = removeBatches(objects, firstPass);
  assert.deepEqual(find(afterRun, referenced), []);
  assert.deepEqual(planDeletion(find(afterRun, referenced), { apply: true }), []);
});

test("planDeletion: a run that stops after one batch resumes with only the leftovers", () => {
  const objects = Array.from({ length: 150 }, (_, index) => aged("generations", `u1/x/${index}.png`, 30));
  const batches = planDeletion(find(objects), { apply: true });
  assert.deepEqual(batches.map((batch) => batch.paths.length), [100, 50]);

  // Crash after the first batch: only that batch reached the Storage.
  const stillThere = removeBatches(objects, batches.slice(0, 1));
  const resumed = planDeletion(find(stillThere), { apply: true });

  assert.deepEqual(resumed, [{ bucket: "generations", paths: batches[1].paths }]);
  assert.deepEqual(find(removeBatches(stillThere, resumed)), []);
});
