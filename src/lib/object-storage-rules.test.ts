import assert from "node:assert/strict";
import test from "node:test";

import {
  BUCKET_RULES,
  assertLogicalBucket,
  objectKey,
  objectPathError,
  r2BucketName,
  r2Endpoint,
  sizeRefusal,
  uploadRefusal,
} from "./object-storage-rules.ts";

const MIB = 1024 * 1024;
const USER = "11111111-2222-4333-8444-555555555555";

test("objectPathError: ordinary <userId>/... paths are accepted", () => {
  for (const path of [`${USER}/elem/a.png`, `${USER}/references/x.mp3`, `${USER}/a-b_c.d.webp`, "é/ok.png"]) {
    assert.equal(objectPathError(path), null, path);
  }
});

test("objectPathError: empty, absolute, empty-segment, dot-segment, backslash and control-character paths are refused", () => {
  const hostile = [
    "",
    "/a.png",
    `${USER}//a.png`,
    `${USER}/`,
    `${USER}/../other/a.png`,
    "../a.png",
    `${USER}/./a.png`,
    ".",
    "..",
    `${USER}\\..\\a.png`,
    `${USER}/a\u0000.png`,
    `${USER}/a\n.png`,
    `${USER}/a\u007f.png`,
  ];
  for (const path of hostile) {
    assert.ok(objectPathError(path), `accepted ${JSON.stringify(path)}`);
  }
});

test("objectPathError: non-strings and keys above 1024 bytes are refused", () => {
  assert.ok(objectPathError(undefined));
  assert.ok(objectPathError(42));
  assert.ok(objectPathError("é".repeat(600)), "1200 UTF-8 bytes");
  assert.equal(objectPathError("a".repeat(1024)), null);
});

test("objectPathError: the message never repeats the path", () => {
  const message = objectPathError(`${USER}/../secret-name.png`);
  assert.ok(message);
  assert.ok(!message.includes("secret-name"));
});

test("objectKey: the logical bucket is the key prefix", () => {
  assert.equal(objectKey("generations", `${USER}/a.png`), `generations/${USER}/a.png`);
});

test("assertLogicalBucket: only the five app buckets are accepted", () => {
  for (const name of ["generations", "elements", "skills", "uploads", "avatars"]) {
    assert.equal(assertLogicalBucket(name), name);
  }
  for (const name of ["constructor", "__proto__", "generations/x", "public", ""]) {
    assert.throws(() => assertLogicalBucket(name), /unknown storage bucket/);
  }
});

test("uploadRefusal: the limits of each bucket come from the Supabase migrations", () => {
  assert.equal(BUCKET_RULES.generations.fileSizeLimit, 50 * MIB);
  assert.equal(BUCKET_RULES.uploads.fileSizeLimit, 50 * MIB);
  assert.equal(BUCKET_RULES.elements.fileSizeLimit, 10 * MIB);
  assert.equal(BUCKET_RULES.skills.fileSizeLimit, 10 * MIB);
  assert.equal(BUCKET_RULES.avatars.fileSizeLimit, 5 * MIB);
});

test("uploadRefusal: the size ceiling is inclusive and one byte more is 413", () => {
  assert.equal(uploadRefusal("generations", 50 * MIB, "video/mp4"), null);
  assert.equal(uploadRefusal("generations", 50 * MIB + 1, "video/mp4")?.statusCode, 413);
  assert.equal(uploadRefusal("elements", 10 * MIB + 1, "image/png")?.statusCode, 413);
  assert.equal(uploadRefusal("avatars", 5 * MIB + 1, "image/png")?.statusCode, 413);
});

test("uploadRefusal: MIME types follow each bucket, including the later audio/mpeg change in generations", () => {
  assert.equal(uploadRefusal("generations", 10, "image/gif"), null);
  assert.equal(uploadRefusal("generations", 10, "audio/mpeg"), null);
  assert.equal(uploadRefusal("uploads", 10, "audio/mpeg"), null);
  assert.equal(uploadRefusal("uploads", 10, "video/webm"), null);
  assert.equal(uploadRefusal("elements", 10, "image/gif")?.statusCode, 415);
  assert.equal(uploadRefusal("elements", 10, "audio/mpeg")?.statusCode, 415);
  assert.equal(uploadRefusal("skills", 10, "video/mp4")?.statusCode, 415);
  assert.equal(uploadRefusal("generations", 10, undefined)?.statusCode, 415);
});

test("uploadRefusal: parameters after the MIME type are ignored and the case does not matter", () => {
  assert.equal(uploadRefusal("elements", 10, "IMAGE/PNG; charset=binary"), null);
});

test("uploadRefusal: a negative or non-finite size is refused", () => {
  assert.equal(uploadRefusal("elements", -1, "image/png")?.statusCode, 400);
  assert.equal(uploadRefusal("elements", Number.NaN, "image/png")?.statusCode, 400);
});

test("sizeRefusal: the bucket ceiling alone, inclusive; a fraction or a negative size is 400", () => {
  assert.equal(sizeRefusal("uploads", 50 * MIB), null);
  assert.equal(sizeRefusal("uploads", 0), null);
  assert.equal(sizeRefusal("uploads", 50 * MIB + 1)?.statusCode, 413);
  assert.equal(sizeRefusal("avatars", 5 * MIB + 1)?.statusCode, 413);
  assert.equal(sizeRefusal("uploads", 1.5)?.statusCode, 400);
  assert.equal(sizeRefusal("uploads", -1)?.statusCode, 400);
  assert.equal(sizeRefusal("uploads", Number.MAX_SAFE_INTEGER + 2)?.statusCode, 400);
  assert.throws(() => sizeRefusal("nope" as never, 1), /unknown storage bucket/);
});

test("r2Endpoint: the account endpoint in lowercase, and nothing for anything that is not an account id", () => {
  assert.equal(
    r2Endpoint("0123456789ABCDEF0123456789abcdef"),
    "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
  );
  for (const raw of [undefined, "", "short", "0123456789abcdef0123456789abcdeg", "x.evil.com;img-src *"]) {
    assert.equal(r2Endpoint(raw), null, String(raw));
  }
});

test("r2Endpoint: a jurisdiction goes into the host, and an unknown one gives nothing", () => {
  const id = "0123456789abcdef0123456789abcdef";
  assert.equal(r2Endpoint(id, "us"), `https://${id}.us.r2.cloudflarestorage.com`);
  assert.equal(r2Endpoint(id, " EU "), `https://${id}.eu.r2.cloudflarestorage.com`);
  assert.equal(r2Endpoint(id, ""), `https://${id}.r2.cloudflarestorage.com`);
  for (const raw of ["br", "us.evil.com", "us/..", "us;img-src *"]) {
    assert.equal(r2Endpoint(id, raw), null, raw);
  }
});

test("r2BucketName: R2 naming rules, nothing else", () => {
  assert.equal(r2BucketName("palette-studio-dev"), "palette-studio-dev");
  for (const raw of [undefined, "", "a", "Bad_Name", "-leading", "has/slash"]) {
    assert.equal(r2BucketName(raw), null, String(raw));
  }
});
