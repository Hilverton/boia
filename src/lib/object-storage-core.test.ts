import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";

import {
  CopyObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import {
  NO_OVERWRITE_COPY_HEADER,
  StorageError,
  createObjectStore,
  createR2Client,
  listObjectsUnder,
  setNoOverwriteCopyHeader,
  statObject,
  toStorageError,
} from "./object-storage-core.ts";

const ACCOUNT_ID = "0123456789abcdef0123456789abcdef";
const BUCKET_NAME = "palette-test-bucket";
const CREDENTIALS = {
  accountId: ACCOUNT_ID,
  accessKeyId: "test-access-key",
  secretAccessKey: "test-secret-key",
};
const USER = "11111111-2222-4333-8444-555555555555";
const OBJECT_PATH = `${USER}/elem/a.png`;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

/** A fake client: records every command and answers with `respond`. No network. */
class FakeS3 {
  sent: unknown[] = [];
  respond: (command: unknown) => unknown;

  constructor(respond: (command: unknown) => unknown = () => ({})) {
    this.respond = respond;
  }

  async send(command: unknown): Promise<unknown> {
    this.sent.push(command);
    return this.respond(command);
  }

  asClient(): S3Client {
    return this as unknown as S3Client;
  }
}

function awsError(name: string, status: number): Error {
  const error = new Error(name) as Error & { $metadata: { httpStatusCode: number } };
  error.name = name;
  error.$metadata = { httpStatusCode: status };
  return error;
}

function inputOf(command: unknown): Record<string, unknown> {
  return (command as { input: Record<string, unknown> }).input;
}

/** Answers a listing with the given pages in order, one per call. */
function pagedFake(pages: unknown[]): FakeS3 {
  let call = 0;
  return new FakeS3(() => {
    const page = pages[call];
    call += 1;
    if (page === undefined) throw new Error("the test asked for more pages than it set up");
    return page;
  });
}

function signer(command: unknown, expiresIn: number): Promise<string> {
  const key = inputOf(command).Key;
  return Promise.resolve(`https://signed.test/${String(key)}?expires=${expiresIn}`);
}

function storeWith(fake: FakeS3, sign = signer) {
  return createObjectStore({ client: fake.asClient(), bucketName: BUCKET_NAME, sign });
}

test("createR2Client: region auto, path-style endpoint of the account, WHEN_REQUIRED checksums", async () => {
  const client = createR2Client(CREDENTIALS);
  assert.equal(await client.config.region(), "auto");
  assert.equal(client.config.forcePathStyle, true);
  const endpoint = await client.config.endpoint?.();
  assert.equal(endpoint?.hostname, `${ACCOUNT_ID}.r2.cloudflarestorage.com`);
  assert.equal(await client.config.requestChecksumCalculation(), "WHEN_REQUIRED");
  assert.equal(await client.config.responseChecksumValidation(), "WHEN_REQUIRED");
});

test("createR2Client: an account id that is not 32 hex characters is refused", () => {
  for (const accountId of ["", "abc", "0123456789abcdef0123456789abcdeg", "x.evil.com/"]) {
    assert.throws(() => createR2Client({ ...CREDENTIALS, accountId }), /account id/);
  }
});

test("upload: writes the logical bucket key with a create-only condition and the content type", async () => {
  const fake = new FakeS3();
  const result = await storeWith(fake).from("elements").upload(OBJECT_PATH, PNG, {
    contentType: "image/png",
    upsert: false,
  });
  assert.deepEqual(result, { data: { path: OBJECT_PATH }, error: null });
  assert.equal(fake.sent.length, 1);
  assert.ok(fake.sent[0] instanceof PutObjectCommand);
  const input = inputOf(fake.sent[0]);
  assert.equal(input.Bucket, BUCKET_NAME);
  assert.equal(input.Key, `elements/${OBJECT_PATH}`);
  assert.equal(input.ContentType, "image/png");
  assert.equal(input.IfNoneMatch, "*");
});

test("upload: the default and upsert true differ only in the create-only condition", async () => {
  const fake = new FakeS3();
  const store = storeWith(fake).from("elements");
  await store.upload(OBJECT_PATH, PNG, { contentType: "image/png" });
  await store.upload(OBJECT_PATH, PNG, { contentType: "image/png", upsert: true });
  assert.equal(inputOf(fake.sent[0]).IfNoneMatch, "*");
  assert.equal(inputOf(fake.sent[1]).IfNoneMatch, undefined);
});

test("upload: hostile paths are refused before any request", async () => {
  const hostile = ["", "/a.png", `${USER}//a.png`, `${USER}/../a.png`, `${USER}/./a.png`, `${USER}\\a.png`, `${USER}/a\n.png`, `${USER}/`];
  for (const path of hostile) {
    const fake = new FakeS3();
    const result = await storeWith(fake).from("elements").upload(path, PNG, { contentType: "image/png" });
    assert.equal(result.data, null, `accepted ${JSON.stringify(path)}`);
    assert.equal(result.error?.statusCode, 400);
    assert.equal(fake.sent.length, 0, `sent a request for ${JSON.stringify(path)}`);
  }
});

test("upload: an object above the bucket limit is refused with 413 and no request", async () => {
  const fake = new FakeS3();
  const tooBig = new Uint8Array(10 * 1024 * 1024 + 1);
  const result = await storeWith(fake).from("elements").upload(OBJECT_PATH, tooBig, { contentType: "image/png" });
  assert.equal(result.error?.statusCode, 413);
  assert.equal(fake.sent.length, 0);
});

test("upload: a MIME type the bucket does not allow is refused with 415 and no request", async () => {
  const fake = new FakeS3();
  const store = storeWith(fake).from("elements");
  for (const contentType of ["image/gif", "video/mp4", "audio/mpeg", undefined]) {
    const result = await store.upload(OBJECT_PATH, PNG, { contentType });
    assert.equal(result.error?.statusCode, 415, `accepted ${String(contentType)}`);
  }
  assert.equal(fake.sent.length, 0);
});

test("upload: R2 answering 412 means the key exists and is reported as 409", async () => {
  const fake = new FakeS3(() => {
    throw awsError("PreconditionFailed", 412);
  });
  const result = await storeWith(fake).from("generations").upload(OBJECT_PATH, PNG, { contentType: "image/png" });
  assert.equal(result.error?.statusCode, 409);
  assert.equal(result.error?.message, "The resource already exists");
});

test("upload: other R2 failures keep their HTTP status", async () => {
  const fake = new FakeS3(() => {
    throw awsError("InternalError", 500);
  });
  const result = await storeWith(fake).from("generations").upload(OBJECT_PATH, PNG, { contentType: "image/png" });
  assert.equal(result.error?.statusCode, 500);
});

test("remove: deletes in batches of 1000 under the logical bucket, quietly", async () => {
  const fake = new FakeS3();
  const paths = Array.from({ length: 2500 }, (_, index) => `${USER}/elem/${index}.png`);
  const result = await storeWith(fake).from("elements").remove(paths);
  assert.equal(result.error, null);
  assert.equal(result.data?.length, 2500);
  const counts = fake.sent.map((command) => {
    assert.ok(command instanceof DeleteObjectsCommand);
    const del = inputOf(command).Delete as { Objects: { Key: string }[]; Quiet: boolean };
    assert.equal(del.Quiet, true);
    assert.ok(del.Objects.every((object) => object.Key.startsWith("elements/")));
    return del.Objects.length;
  });
  assert.deepEqual(counts, [1000, 1000, 500]);
});

test("remove: one hostile path refuses the whole call before anything is deleted", async () => {
  const fake = new FakeS3();
  const result = await storeWith(fake).from("elements").remove([OBJECT_PATH, "../other/x.png"]);
  assert.equal(result.error?.statusCode, 400);
  assert.equal(fake.sent.length, 0);
});

test("remove: keys R2 reports as failed become an error, with their count and no key", async () => {
  const fake = new FakeS3(() => ({ Errors: [{ Key: "elements/secret-key", Code: "AccessDenied" }] }));
  const result = await storeWith(fake).from("elements").remove([OBJECT_PATH]);
  assert.equal(result.error?.statusCode, 500);
  assert.equal(result.error?.message, "1 object(s) could not be removed");
  assert.ok(!result.error?.message.includes("secret-key"));
});

test("remove: an empty list sends nothing", async () => {
  const fake = new FakeS3();
  const result = await storeWith(fake).from("elements").remove([]);
  assert.deepEqual(result, { data: [], error: null });
  assert.equal(fake.sent.length, 0);
});

test("createSignedUrls: signs the logical key with the TTL given", async () => {
  const fake = new FakeS3();
  const seen: { key: unknown; ttl: number }[] = [];
  const result = await storeWith(fake, (command, ttl) => {
    seen.push({ key: inputOf(command).Key, ttl });
    return signer(command, ttl);
  })
    .from("skills")
    .createSignedUrls([`${USER}/skill/m.png`], 3600);
  assert.equal(result.error, null);
  assert.deepEqual(result.data, [
    { path: `${USER}/skill/m.png`, signedUrl: `https://signed.test/skills/${USER}/skill/m.png?expires=3600`, error: null },
  ]);
  assert.deepEqual(seen, [{ key: `skills/${USER}/skill/m.png`, ttl: 3600 }]);
  assert.equal(fake.sent.length, 0, "signing is local: no request is sent");
});

test("createSignedUrls: a hostile path gets an entry error and is never signed", async () => {
  let signs = 0;
  const result = await storeWith(new FakeS3(), (command, ttl) => {
    signs += 1;
    return signer(command, ttl);
  })
    .from("generations")
    .createSignedUrls([OBJECT_PATH, "../x.png", "/x.png"], 300);
  assert.equal(signs, 1);
  assert.equal(result.data?.[0].error, null);
  assert.ok(result.data?.[1].error && result.data[1].signedUrl === "");
  assert.ok(result.data?.[2].error && result.data[2].signedUrl === "");
});

test("createSignedUrls: a TTL outside 1 s to 7 days is refused", async () => {
  for (const ttl of [0, -1, 1.5, 604801]) {
    const result = await storeWith(new FakeS3()).from("generations").createSignedUrls([OBJECT_PATH], ttl);
    assert.equal(result.error?.statusCode, 400, `accepted ttl ${ttl}`);
  }
});

test("createSignedUrls: a signer failure is an entry error, not a thrown exception", async () => {
  const result = await storeWith(new FakeS3(), () => Promise.reject(new Error("no credentials"))).from("generations").createSignedUrls([OBJECT_PATH], 300);
  assert.equal(result.data?.[0].error, "no credentials");
  assert.equal(result.data?.[0].signedUrl, "");
});

test("download: returns a Blob with the stored content type", async () => {
  const fake = new FakeS3(() => ({
    Body: { transformToByteArray: async () => PNG },
    ContentType: "image/png",
  }));
  const result = await storeWith(fake).from("uploads").download(`${USER}/u.png`);
  assert.equal(result.error, null);
  assert.ok(fake.sent[0] instanceof GetObjectCommand);
  assert.equal(inputOf(fake.sent[0]).Key, `uploads/${USER}/u.png`);
  assert.equal(result.data?.type, "image/png");
  assert.deepEqual(new Uint8Array(await result.data!.arrayBuffer()), PNG);
});

test("download: a missing object is a 404 error with no data", async () => {
  const fake = new FakeS3(() => {
    throw awsError("NoSuchKey", 404);
  });
  const result = await storeWith(fake).from("uploads").download(`${USER}/gone.png`);
  assert.equal(result.data, null);
  assert.equal(result.error?.statusCode, 404);
});

test("exists: true when HEAD succeeds, false on 404, and a real failure rejects", async () => {
  const found = storeWith(new FakeS3()).from("generations");
  assert.deepEqual(await found.exists(OBJECT_PATH), { data: true, error: null });

  const missing = storeWith(new FakeS3(() => {
    throw awsError("NotFound", 404);
  })).from("generations");
  assert.deepEqual(await missing.exists(OBJECT_PATH), { data: false, error: null });

  const broken = storeWith(new FakeS3(() => {
    throw awsError("Forbidden", 403);
  })).from("generations");
  await assert.rejects(() => broken.exists(OBJECT_PATH), { statusCode: 403 });
});

test("copy: refuses when the target exists and sends no CopyObject", async () => {
  const fake = new FakeS3();
  const result = await storeWith(fake).from("generations").copy(OBJECT_PATH, `${USER}/references/b.png`);
  assert.equal(result.error?.statusCode, 409);
  assert.ok(fake.sent[0] instanceof HeadObjectCommand, "only the target lookup is sent");
  assert.equal(fake.sent.filter((command) => command instanceof CopyObjectCommand).length, 0);
});

test("copy: a missing target is copied with an encoded source and a create-only condition", async () => {
  const fake = new FakeS3((command) => {
    if (command instanceof HeadObjectCommand) throw awsError("NotFound", 404);
    return {};
  });
  const target = `${USER}/references/b c.png`;
  const result = await storeWith(fake).from("generations").copy(OBJECT_PATH, target);
  assert.deepEqual(result, { data: { path: target }, error: null });
  const copy = fake.sent.find((command) => command instanceof CopyObjectCommand);
  assert.ok(copy);
  assert.equal(inputOf(copy).CopySource, `${BUCKET_NAME}/generations/${USER}/elem/a.png`);
  assert.equal(inputOf(copy).Key, `generations/${target}`);
});

test("copy: a 412 from R2 is reported as 409", async () => {
  const fake = new FakeS3((command) => {
    if (command instanceof HeadObjectCommand) throw awsError("NotFound", 404);
    throw awsError("PreconditionFailed", 412);
  });
  const result = await storeWith(fake).from("generations").copy(OBJECT_PATH, `${USER}/references/c.png`);
  assert.equal(result.error?.statusCode, 409);
});

test("copy: hostile source or target is refused before any request", async () => {
  const fake = new FakeS3();
  const store = storeWith(fake).from("generations");
  assert.equal((await store.copy("../x.png", `${USER}/b.png`)).error?.statusCode, 400);
  assert.equal((await store.copy(OBJECT_PATH, `${USER}/../b.png`)).error?.statusCode, 400);
  assert.equal(fake.sent.length, 0);
});

test("list: direct children only, folders with a null id, pages followed, offset and limit applied", async () => {
  const prefix = "generations/";
  const pages = [
    {
      CommonPrefixes: [{ Prefix: `${prefix}${USER}/a/` }],
      Contents: [{ Key: `${prefix}${USER}/`, Size: 0 }, { Key: `${prefix}${USER}/x.png`, Size: 7, LastModified: new Date("2026-01-02T00:00:00Z") }],
      IsTruncated: true,
      NextContinuationToken: "t1",
    },
    {
      CommonPrefixes: [],
      Contents: [{ Key: `${prefix}${USER}/b.png`, Size: 9 }],
      IsTruncated: false,
    },
  ];
  const fake = pagedFake(pages);
  const result = await storeWith(fake).from("generations").list(USER, { limit: 2, offset: 0 });
  assert.equal(result.error, null);
  assert.deepEqual(result.data?.map((entry) => [entry.name, entry.id]), [
    ["a", null],
    ["b.png", `${prefix}${USER}/b.png`],
  ]);
  assert.equal(inputOf(fake.sent[0]).Delimiter, "/");
  assert.equal(inputOf(fake.sent[1]).ContinuationToken, "t1");
  const second = await storeWith(pagedFake(pages)).from("generations").list(USER, { limit: 1, offset: 1 });
  assert.deepEqual(second.data?.map((entry) => entry.name), ["b.png"]);
});

test("list: a truncated page without a continuation token is an error, never a silent stop", async () => {
  const fake = new FakeS3(() => ({ Contents: [], IsTruncated: true }));
  const result = await storeWith(fake).from("generations").list(USER);
  assert.equal(result.data, null);
  assert.equal(result.error?.statusCode, 500);
});

test("listObjectsUnder: every object of a logical bucket, recursively, with its path inside the bucket", async () => {
  const pages = [
    { Contents: [{ Key: `uploads/${USER}/a.png`, Size: 1, LastModified: new Date(0) }], IsTruncated: true, NextContinuationToken: "n" },
    { Contents: [{ Key: `uploads/${USER}/deep/b.mp4`, Size: 2 }, { Key: "uploads/" }], IsTruncated: false },
  ];
  const fake = pagedFake(pages);
  const objects = await listObjectsUnder(fake.asClient(), BUCKET_NAME, "uploads");
  assert.deepEqual(objects.map((object) => object.path), [`${USER}/a.png`, `${USER}/deep/b.mp4`]);
  assert.equal(inputOf(fake.sent[0]).Prefix, "uploads/");
  assert.equal(inputOf(fake.sent[0]).Delimiter, undefined);
});

test("statObject: the size of an existing object, null when missing, other failures thrown", async () => {
  const found = new FakeS3(() => ({ ContentLength: 42 }));
  assert.deepEqual(await statObject(found.asClient(), BUCKET_NAME, "elements", OBJECT_PATH), { size: 42 });
  const missing = new FakeS3(() => {
    throw awsError("NotFound", 404);
  });
  assert.equal(await statObject(missing.asClient(), BUCKET_NAME, "elements", OBJECT_PATH), null);
  const broken = new FakeS3(() => {
    throw awsError("Forbidden", 403);
  });
  await assert.rejects(statObject(broken.asClient(), BUCKET_NAME, "elements", OBJECT_PATH), StorageError);
});

test("setNoOverwriteCopyHeader: sets R2's destination condition and refuses a request without headers", () => {
  const request = { headers: {} as Record<string, string> };
  setNoOverwriteCopyHeader(request);
  assert.equal(request.headers[NO_OVERWRITE_COPY_HEADER], "*");
  assert.throws(() => setNoOverwriteCopyHeader({}), StorageError);
});

test("toStorageError: keeps StorageError as is, reads HTTP status and not-found names", () => {
  const existing = new StorageError("kept", 418);
  assert.equal(toStorageError(existing), existing);
  assert.equal(toStorageError(awsError("NoSuchKey", 404)).statusCode, 404);
  assert.equal(toStorageError(new Error("plain")).statusCode, 500);
  assert.equal(toStorageError(undefined).message, "storage request failed");
});

// Wire-level checks: the real SDK signs each request and hands it to a capturing transport.
// Nothing leaves the process; these prove the path-style URL, the R2 headers and the presigned TTL.
function capturingClient(answer: (request: CapturedRequest) => { statusCode: number; body?: string }) {
  const captured: CapturedRequest[] = [];
  const requestHandler = {
    handle: async (request: { method: string; hostname: string; path: string; headers: Record<string, string> }) => {
      // Header names are compared lowercased: the SDK keeps the case it was given.
      const headers = Object.fromEntries(
        Object.entries(request.headers).map(([name, value]) => [name.toLowerCase(), value]),
      );
      captured.push({ method: request.method, hostname: request.hostname, path: request.path, headers });
      const answered = answer({ method: request.method, hostname: request.hostname, path: request.path, headers });
      return {
        response: {
          statusCode: answered.statusCode,
          headers: {},
          body: Readable.from(answered.body ? [answered.body] : []),
        },
      };
    },
  };
  const client = createR2Client(CREDENTIALS, requestHandler as unknown as Parameters<typeof createR2Client>[1]);
  return { client, captured };
}

interface CapturedRequest {
  method: string;
  hostname: string;
  path: string;
  headers: Record<string, string>;
}

test("wire: a create-only upload is a path-style PUT with If-None-Match and no checksum header", async () => {
  const { client, captured } = capturingClient(() => ({ statusCode: 200 }));
  const result = await createObjectStore({ client, bucketName: BUCKET_NAME })
    .from("elements")
    .upload(OBJECT_PATH, PNG, { contentType: "image/png" });
  assert.equal(result.error, null);
  const [request] = captured;
  assert.equal(request.method, "PUT");
  assert.equal(request.hostname, `${ACCOUNT_ID}.r2.cloudflarestorage.com`);
  assert.equal(request.path, `/${BUCKET_NAME}/elements/${OBJECT_PATH}`);
  assert.equal(request.headers["if-none-match"], "*");
  assert.equal(request.headers["content-type"], "image/png");
  assert.ok(!Object.keys(request.headers).some((name) => name.startsWith("x-amz-checksum") || name === "x-amz-sdk-checksum-algorithm"));
});

test("wire: a copy carries R2's destination condition and an encoded copy source", async () => {
  const { client, captured } = capturingClient((request) =>
    request.method === "HEAD" ? { statusCode: 404 } : { statusCode: 200, body: "<CopyObjectResult><ETag>\"e\"</ETag></CopyObjectResult>" },
  );
  const result = await createObjectStore({ client, bucketName: BUCKET_NAME })
    .from("generations")
    .copy(OBJECT_PATH, `${USER}/references/x y.png`);
  assert.equal(result.error, null);
  const copy = captured.find((request) => request.method === "PUT");
  assert.ok(copy);
  assert.equal(copy.headers[NO_OVERWRITE_COPY_HEADER], "*");
  assert.equal(copy.headers["x-amz-copy-source"], `${BUCKET_NAME}/generations/${USER}/elem/a.png`);
  assert.equal(copy.path, `/${BUCKET_NAME}/generations/${USER}/references/x%20y.png`);
});

test("wire: a presigned GET names the account host, the path-style key and the 3600 s TTL", async () => {
  const { client } = capturingClient(() => ({ statusCode: 200 }));
  const result = await createObjectStore({ client, bucketName: BUCKET_NAME })
    .from("generations")
    .createSignedUrls([OBJECT_PATH], 3600);
  const url = new URL(result.data?.[0].signedUrl ?? "");
  assert.equal(url.origin, `https://${ACCOUNT_ID}.r2.cloudflarestorage.com`);
  assert.equal(url.pathname, `/${BUCKET_NAME}/generations/${OBJECT_PATH}`);
  assert.equal(url.searchParams.get("X-Amz-Expires"), "3600");
  assert.ok(url.searchParams.get("X-Amz-Signature"));
});

test("createR2Client: the jurisdiction reaches the host of the signed URL", async () => {
  const client = createR2Client({ ...CREDENTIALS, jurisdiction: "us" });
  const { data } = await createObjectStore({ client, bucketName: "media" })
    .from("generations")
    .createSignedUrls([OBJECT_PATH], 60);
  assert.equal(new URL(data![0].signedUrl!).hostname, `${ACCOUNT_ID}.us.r2.cloudflarestorage.com`);
});

const PENDING_PATH = `pending/${USER}/33333333-3333-4333-8333-333333333333`;
const UPLOADS_CEILING_BYTES = 50 * 1024 * 1024;

test("head: the size of an existing object, data null when missing, other failures are errors", async () => {
  const path = `pending/${USER}/a`;
  const found = await storeWith(new FakeS3(() => ({ ContentLength: 42 }))).from("uploads").head(path);
  assert.deepEqual(found, { data: { size: 42 }, error: null });

  const missing = await storeWith(
    new FakeS3(() => {
      throw awsError("NotFound", 404);
    }),
  )
    .from("uploads")
    .head(path);
  assert.deepEqual(missing, { data: null, error: null });

  const broken = await storeWith(
    new FakeS3(() => {
      throw awsError("Forbidden", 403);
    }),
  )
    .from("uploads")
    .head(path);
  assert.equal(broken.data, null);
  assert.equal(broken.error?.statusCode, 403);
});

test("head: a hostile path is refused before any request", async () => {
  const fake = new FakeS3();
  const result = await storeWith(fake).from("uploads").head("../x");
  assert.equal(result.data, null);
  assert.equal(result.error?.statusCode, 400);
  assert.equal(fake.sent.length, 0);
});

test("createSignedUploadUrl: a PUT to the path-style key for the TTL, with Content-Length among the signed headers", async () => {
  const store = createObjectStore({ client: createR2Client(CREDENTIALS), bucketName: BUCKET_NAME }).from("uploads");
  const result = await store.createSignedUploadUrl(PENDING_PATH, { sizeBytes: 1234, expiresIn: 600 });
  assert.equal(result.error, null);
  const url = new URL(result.data?.signedUrl ?? "");
  assert.equal(url.origin, `https://${ACCOUNT_ID}.r2.cloudflarestorage.com`);
  assert.equal(url.pathname, `/${BUCKET_NAME}/uploads/${PENDING_PATH}`);
  assert.equal(url.searchParams.get("X-Amz-Expires"), "600");
  const signedHeaders = (url.searchParams.get("X-Amz-SignedHeaders") ?? "").split(";");
  assert.ok(signedHeaders.includes("content-length"), `SignedHeaders=${signedHeaders.join(";")}`);
  assert.ok(signedHeaders.includes("host"));
  assert.ok(url.searchParams.get("X-Amz-Signature"));
  // Checksums stay off: R2 would reject a CRC header the curl client does not send.
  assert.equal([...url.searchParams.keys()].some((name) => /checksum/i.test(name)), false);
});

test("createSignedUploadUrl: the length is part of the signature (same key, date and TTL; another size gives another signature)", async () => {
  const signingDate = new Date("2026-12-30T12:00:00Z");
  const presign = (ContentLength: number) =>
    getSignedUrl(
      createR2Client(CREDENTIALS),
      new PutObjectCommand({ Bucket: BUCKET_NAME, Key: `uploads/${PENDING_PATH}`, ContentLength }),
      { expiresIn: 600, signingDate },
    );
  const declared = new URL(await presign(1234));
  const other = new URL(await presign(1235));
  assert.equal(declared.searchParams.get("X-Amz-Date"), other.searchParams.get("X-Amz-Date"));
  assert.equal(declared.searchParams.get("X-Amz-SignedHeaders"), other.searchParams.get("X-Amz-SignedHeaders"));
  assert.ok(declared.searchParams.get("X-Amz-SignedHeaders")?.includes("content-length"));
  assert.notEqual(declared.searchParams.get("X-Amz-Signature"), other.searchParams.get("X-Amz-Signature"));
});

test("createSignedUploadUrl: a size above the bucket ceiling, a fraction, a bad TTL or a hostile path is refused with no URL", async () => {
  const store = createObjectStore({ client: createR2Client(CREDENTIALS), bucketName: BUCKET_NAME }).from("uploads");
  const refused: [string, { sizeBytes: number; expiresIn: number }, number][] = [
    [PENDING_PATH, { sizeBytes: UPLOADS_CEILING_BYTES + 1, expiresIn: 600 }, 413],
    [PENDING_PATH, { sizeBytes: 1.5, expiresIn: 600 }, 400],
    [PENDING_PATH, { sizeBytes: -1, expiresIn: 600 }, 400],
    [PENDING_PATH, { sizeBytes: 10, expiresIn: 0 }, 400],
    [PENDING_PATH, { sizeBytes: 10, expiresIn: 604801 }, 400],
  ];
  for (const [path, options, status] of refused) {
    const result = await store.createSignedUploadUrl(path, options);
    assert.equal(result.data, null, JSON.stringify(options));
    assert.equal(result.error?.statusCode, status, JSON.stringify(options));
  }
  const hostile = await store.createSignedUploadUrl("../x", { sizeBytes: 10, expiresIn: 600 });
  assert.equal(hostile.data, null);
  assert.equal(hostile.error?.statusCode, 400);
});
