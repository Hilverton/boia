import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { ownsAudioPaths } from "./audio-references.ts";
import {
  buildRecreateRequest,
  discardReplayCopies,
  imageMimeFromPath,
  isOwnStoragePath,
  planRecreate,
  RECREATE_COPY_ERROR,
  RECREATE_INSUFFICIENT_ERROR,
  RECREATE_NOT_READY_ERROR,
  RECREATE_NOT_VIDEO_ERROR,
  RECREATE_READ_ERROR,
  type RecreateSource,
  type ReplayStorage,
} from "./recreate-request.ts";

const USER = "5f0c6a2e-1b7d-4c1a-9e2b-3d4f5a6b7c8d";
const OTHER = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const PROJECT = "7d8e9f00-1a2b-4c3d-8e4f-5a6b7c8d9e0f";
const MODEL = "bytedance:seedance@1";
const PROMPT = "Um @Herói caminha pela praia";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 4, 5]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 6, 7, 8]);
const MP3 = new Uint8Array([0x49, 0x44, 0x33, 9, 9]);

function attachmentPath(ext = "png", owner = USER): string {
  return `${owner}/references/${randomUUID()}.${ext}`;
}

function audioPath(owner = USER): string {
  return `${owner}/references/${randomUUID()}.mp3`;
}

function ref(label: string, kind: string, origin: string, path?: string) {
  return { label, kind, origin, ...(path !== undefined ? { path } : {}) };
}

function videoRow(params: unknown, overrides: Partial<RecreateSource> = {}): RecreateSource {
  return {
    type: "video",
    status: "ready",
    prompt: PROMPT,
    negative_prompt: null,
    model_key: MODEL,
    aspect_ratio: "16:9",
    project_id: PROJECT,
    quality: null,
    params,
    ...overrides,
  };
}

function dataUrl(mime: string, bytes: Uint8Array): string {
  return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

/** An in-memory bucket that records every call. `failCopyAt` fails the nth copy; `failDownload` a path. */
function fakeStorage(
  initial: Array<[string, Uint8Array]>,
  options: { failCopyAt?: number; failDownload?: string } = {},
) {
  const objects = new Map<string, Uint8Array>(initial);
  const calls = {
    exists: [] as string[],
    download: [] as string[],
    copy: [] as Array<[string, string]>,
    remove: [] as string[][],
  };
  let copyCount = 0;
  const storage: ReplayStorage = {
    async exists(path) {
      calls.exists.push(path);
      return { data: objects.has(path), error: null };
    },
    async download(path) {
      calls.download.push(path);
      const bytes = objects.get(path);
      if (!bytes || path === options.failDownload) {
        return { data: null, error: new Error("download failed") };
      }
      return { data: new Blob([new Uint8Array(bytes).buffer]), error: null };
    },
    async copy(from, to) {
      copyCount += 1;
      calls.copy.push([from, to]);
      const bytes = objects.get(from);
      if (!bytes || copyCount === options.failCopyAt) {
        return { error: new Error("copy failed") };
      }
      objects.set(to, bytes);
      return { error: null };
    },
    async remove(paths) {
      calls.remove.push([...paths]);
      for (const path of paths) objects.delete(path);
    },
  };
  return { storage, calls, objects };
}

function untouched(calls: { exists: string[]; download: string[]; copy: unknown[] }): boolean {
  return calls.exists.length === 0 && calls.download.length === 0 && calls.copy.length === 0;
}

test("buildRecreateRequest: attachments, frames, audio and video references become the video body", async () => {
  const element = `${USER}/element-1/front.png`;
  const a1 = attachmentPath("png");
  const a2 = attachmentPath("jpg");
  const first = attachmentPath("webp");
  const last = attachmentPath("png");
  const audio = audioPath();
  const videoIds = [randomUUID()];
  const row = videoRow(
    {
      duration: 5,
      resolution: "720p",
      width: 1280,
      height: 720,
      references: [
        ref("@Herói", "image", "element", element),
        ref("Primeiro quadro", "image", "attachment", first),
        ref("Anexo 1", "image", "attachment", a1),
        ref("Último quadro", "image", "attachment", last),
        ref("Anexo 2", "image", "attachment", a2),
        ref("Áudio 1", "audio", "attachment", audio),
      ],
      referenceVideoIds: videoIds,
    },
    { quality: "720p", negative_prompt: "borrado" },
  );
  const { storage, calls, objects } = fakeStorage([
    [a1, PNG],
    [a2, JPG],
    [first, WEBP],
    [last, PNG],
    [audio, MP3],
  ]);

  const built = await buildRecreateRequest({ row, userId: USER, storage });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const body = built.body;

  assert.equal(body.modelId, MODEL);
  assert.equal(body.prompt, PROMPT, "the prompt is replayed raw, with its @handles");
  assert.equal(body.projectId, PROJECT, "the original project");
  assert.equal(body.aspectRatio, "16:9");
  assert.equal(body.duration, 5);
  assert.equal(body.resolution, "720p");
  assert.equal(body.negativePrompt, "borrado");
  assert.deepEqual(body.referenceVideoIds, videoIds);

  // Attachments keep their order; frames go first then last, whatever their order in the list.
  assert.deepEqual(body.attachments, [dataUrl("image/png", PNG), dataUrl("image/jpeg", JPG)]);
  assert.deepEqual(body.frameImages, [dataUrl("image/webp", WEBP), dataUrl("image/png", PNG)]);

  // Audio goes as a copy, never as the stored path.
  const copyPaths = body.referenceAudioPaths as string[];
  assert.equal(copyPaths.length, 1);
  assert.notEqual(copyPaths[0], audio);
  assert.equal(ownsAudioPaths(USER, copyPaths), true, "the copy is in the caller's audio shape");
  assert.deepEqual(calls.copy, [[audio, copyPaths[0]]]);
  assert.deepEqual(built.copies, copyPaths);
  assert.equal(objects.has(audio), true, "the original audio object is untouched");

  // Element references are re-resolved from the prompt: never read, never sent.
  assert.equal(calls.exists.includes(element), false);
  assert.equal(calls.download.includes(element), false);
  assert.deepEqual(
    new Set(calls.download),
    new Set([a1, a2, first, last]),
  );

  // Fields the stored row does not keep, and derived sizes, are not replayed.
  for (const key of ["width", "height", "ignoreMissing", "seed", "taskUUID"]) {
    assert.equal(key in body, false, `${key} is not replayed`);
  }
});

test("buildRecreateRequest: element references are skipped and their objects never read", async () => {
  const row = videoRow({
    references: [ref("@Herói", "image", "element", `${OTHER}/element-9/front.png`)],
  });
  const { storage, calls } = fakeStorage([]);

  const built = await buildRecreateRequest({ row, userId: USER, storage });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal("attachments" in built.body, false);
  assert.equal("frameImages" in built.body, false);
  assert.equal("referenceAudioPaths" in built.body, false);
  assert.equal(untouched(calls), true);
});

test("planRecreate: a foreign or malformed stored path refuses the replay before any Storage call", async () => {
  const hostile = [
    `${OTHER}/references/${randomUUID()}.png`,
    `${USER}/../${OTHER}/references/${randomUUID()}.png`,
    `${USER}/references/../../${OTHER}/x.png`,
    `${USER}x/references/${randomUUID()}.png`,
    `${USER}/`,
    `${USER}/references//${randomUUID()}.png`,
    `${USER}\\references\\${randomUUID()}.png`,
    `/${USER}/references/${randomUUID()}.png`,
    `references/${randomUUID()}.png`,
  ];
  for (const path of hostile) {
    for (const label of ["Anexo 1", "Primeiro quadro"]) {
      const row = videoRow({ references: [ref(label, "image", "attachment", path)] });
      const planned = planRecreate(row, USER);
      assert.equal(planned.ok, false, `${label} ${path}`);
      if (planned.ok) continue;
      assert.equal(planned.status, 422);
      assert.equal(planned.error, RECREATE_INSUFFICIENT_ERROR);

      const { storage, calls } = fakeStorage([[path, PNG]]);
      const built = await buildRecreateRequest({ row, userId: USER, storage });
      assert.equal(built.ok, false);
      assert.equal(untouched(calls), true, `no Storage call for ${path}`);
    }
  }

  for (const path of [
    `${OTHER}/references/${randomUUID()}.mp3`,
    `${USER}/references/${randomUUID()}.wav`,
    `${USER}/references/clip.mp3`,
    `${USER}/references/${randomUUID().toUpperCase()}.mp3`,
  ]) {
    const row = videoRow({ references: [ref("Áudio 1", "audio", "attachment", path)] });
    assert.deepEqual(planRecreate(row, USER), {
      ok: false,
      status: 422,
      error: RECREATE_INSUFFICIENT_ERROR,
    }, path);
  }
});

test("isOwnStoragePath: only the caller's own folder, with no empty, dot or backslash segment", () => {
  assert.equal(isOwnStoragePath(USER, `${USER}/references/a.png`), true);
  assert.equal(isOwnStoragePath(USER, `${USER}/a`), true);
  assert.equal(isOwnStoragePath(USER, `${OTHER}/references/a.png`), false);
  assert.equal(isOwnStoragePath(USER, `${USER}/`), false);
  assert.equal(isOwnStoragePath(USER, `${USER}/./a.png`), false);
  assert.equal(isOwnStoragePath(USER, `${USER}/../a.png`), false);
  assert.equal(isOwnStoragePath(USER, `${USER}\\a.png`), false);
  assert.equal(isOwnStoragePath(USER, undefined), false);
  assert.equal(isOwnStoragePath("", "/a.png"), false);
});

test("imageMimeFromPath: png, jpeg and webp only, read from the extension", () => {
  assert.equal(imageMimeFromPath("u/references/a.png"), "image/png");
  assert.equal(imageMimeFromPath("u/references/A.PNG"), "image/png");
  assert.equal(imageMimeFromPath("u/references/a.jpg"), "image/jpeg");
  assert.equal(imageMimeFromPath("u/references/a.jpeg"), "image/jpeg");
  assert.equal(imageMimeFromPath("u/references/a.webp"), "image/webp");
  assert.equal(imageMimeFromPath("u/references/a.gif"), null);
  assert.equal(imageMimeFromPath("u/references/a.png.gif"), null);
  assert.equal(imageMimeFromPath("u/references/a."), null);
  assert.equal(imageMimeFromPath("u/references/.png"), null);
  assert.equal(imageMimeFromPath("u.png/references/a"), null);
});

test("planRecreate: a video row that is not video is refused, and nothing is read", async () => {
  for (const type of ["image", "audio", ""]) {
    const planned = planRecreate(videoRow({}, { type }), USER);
    assert.deepEqual(planned, { ok: false, status: 422, error: RECREATE_NOT_VIDEO_ERROR });
  }
  const { storage, calls } = fakeStorage([]);
  const built = await buildRecreateRequest({
    row: videoRow({}, { type: "image" }),
    userId: USER,
    storage,
  });
  assert.deepEqual(built, { ok: false, status: 422, error: RECREATE_NOT_VIDEO_ERROR });
  assert.equal(untouched(calls), true);
});

test("planRecreate: only a ready row can be recreated", () => {
  for (const status of ["generating", "failed", "pending"]) {
    assert.deepEqual(planRecreate(videoRow({}, { status }), USER), {
      ok: false,
      status: 422,
      error: RECREATE_NOT_READY_ERROR,
    });
  }
});

test("planRecreate: a row missing a field the video request needs is refused as insufficient", () => {
  const broken: Array<Partial<RecreateSource>> = [
    { model_key: null },
    { model_key: "" },
    { prompt: "   " },
    { aspect_ratio: null },
    { project_id: null },
  ];
  for (const overrides of broken) {
    assert.deepEqual(planRecreate(videoRow({}, overrides), USER), {
      ok: false,
      status: 422,
      error: RECREATE_INSUFFICIENT_ERROR,
    });
  }
});

test("planRecreate: a missing duration is left to the model default; resolution falls back to quality", () => {
  const withoutDuration = planRecreate(videoRow({ resolution: "1080p" }, { quality: "720p" }), USER);
  assert.equal(withoutDuration.ok, true);
  if (!withoutDuration.ok) return;
  assert.equal("duration" in withoutDuration.plan.fields, false);
  assert.equal(withoutDuration.plan.fields.resolution, "1080p");

  const fromQuality = planRecreate(videoRow({}, { quality: "720p" }), USER);
  assert.equal(fromQuality.ok, true);
  if (!fromQuality.ok) return;
  assert.equal("duration" in fromQuality.plan.fields, false);
  assert.equal(fromQuality.plan.fields.resolution, "720p");

  const bare = planRecreate(videoRow({ duration: "5" }), USER);
  assert.equal(bare.ok, true);
  if (!bare.ok) return;
  assert.equal("duration" in bare.plan.fields, false, "a non-number duration is not sent");
  assert.equal("resolution" in bare.plan.fields, false);
});

test("planRecreate: a legacy row with no params replays from its columns alone", async () => {
  for (const params of [null, undefined, "legado", []]) {
    const { storage, calls } = fakeStorage([]);
    const built = await buildRecreateRequest({
      row: videoRow(params),
      userId: USER,
      storage,
    });
    assert.equal(built.ok, true, `params ${JSON.stringify(params)}`);
    if (!built.ok) continue;
    assert.deepEqual(built.body, {
      modelId: MODEL,
      prompt: PROMPT,
      projectId: PROJECT,
      aspectRatio: "16:9",
    });
    assert.deepEqual(built.copies, []);
    assert.equal(untouched(calls), true);
  }
});

test("planRecreate: the negative prompt is replayed when stored and omitted when not", () => {
  const set = planRecreate(videoRow({}, { negative_prompt: "sem texto" }), USER);
  assert.equal(set.ok && set.plan.fields.negativePrompt, "sem texto");
  const unset = planRecreate(videoRow({}, { negative_prompt: null }), USER);
  assert.equal(unset.ok && "negativePrompt" in unset.plan.fields, false);
});

test("planRecreate: stored video references must be a list of strings; an empty list is omitted", () => {
  for (const referenceVideoIds of [[123], "abc", { 0: "x" }]) {
    assert.deepEqual(planRecreate(videoRow({ referenceVideoIds }), USER), {
      ok: false,
      status: 422,
      error: RECREATE_INSUFFICIENT_ERROR,
    });
  }
  const empty = planRecreate(videoRow({ referenceVideoIds: [] }), USER);
  assert.equal(empty.ok && "referenceVideoIds" in empty.plan.fields, false);
});

test("planRecreate: a last frame without a first frame is refused", () => {
  const row = videoRow({
    references: [ref("Último quadro", "image", "attachment", attachmentPath("png"))],
  });
  assert.deepEqual(planRecreate(row, USER), {
    ok: false,
    status: 422,
    error: RECREATE_INSUFFICIENT_ERROR,
  });
});

test("planRecreate: an image of a type other than png, jpeg or webp refuses the replay", async () => {
  const path = attachmentPath("gif");
  const row = videoRow({ references: [ref("Anexo 1", "image", "attachment", path)] });
  const { storage, calls } = fakeStorage([[path, PNG]]);
  const built = await buildRecreateRequest({ row, userId: USER, storage });
  assert.deepEqual(built, { ok: false, status: 422, error: RECREATE_INSUFFICIENT_ERROR });
  assert.equal(untouched(calls), true);
});

test("buildRecreateRequest: a stored object missing from Storage refuses, with no download and no copy", async () => {
  const present = audioPath();
  const gone = attachmentPath("png");
  const row = videoRow({
    references: [
      ref("Anexo 1", "image", "attachment", gone),
      ref("Áudio 1", "audio", "attachment", present),
    ],
  });
  const { storage, calls, objects } = fakeStorage([[present, MP3]]);
  const built = await buildRecreateRequest({ row, userId: USER, storage });
  assert.deepEqual(built, { ok: false, status: 422, error: RECREATE_INSUFFICIENT_ERROR });
  assert.deepEqual(calls.download, []);
  assert.deepEqual(calls.copy, []);
  assert.equal(objects.has(present), true);
});

test("buildRecreateRequest: a failed audio copy removes the copies already made and keeps the originals", async () => {
  const first = audioPath();
  const second = audioPath();
  const row = videoRow({
    references: [
      ref("Áudio 1", "audio", "attachment", first),
      ref("Áudio 2", "audio", "attachment", second),
    ],
  });
  const { storage, calls, objects } = fakeStorage(
    [
      [first, MP3],
      [second, MP3],
    ],
    { failCopyAt: 2 },
  );

  const built = await buildRecreateRequest({ row, userId: USER, storage });
  assert.deepEqual(built, { ok: false, status: 500, error: RECREATE_COPY_ERROR });
  assert.equal(calls.copy.length, 2);
  const madeCopy = calls.copy[0][1];
  assert.deepEqual(calls.remove, [[madeCopy]], "only the copy that was made is removed");
  assert.equal(objects.has(madeCopy), false);
  assert.equal(objects.has(first), true);
  assert.equal(objects.has(second), true);
});

test("buildRecreateRequest: a failed read of an attachment fails before any copy is made", async () => {
  const attachment = attachmentPath("png");
  const audio = audioPath();
  const row = videoRow({
    references: [
      ref("Anexo 1", "image", "attachment", attachment),
      ref("Áudio 1", "audio", "attachment", audio),
    ],
  });
  const { storage, calls, objects } = fakeStorage(
    [
      [attachment, PNG],
      [audio, MP3],
    ],
    { failDownload: attachment },
  );

  const built = await buildRecreateRequest({ row, userId: USER, storage });
  assert.deepEqual(built, { ok: false, status: 500, error: RECREATE_READ_ERROR });
  assert.deepEqual(calls.copy, []);
  assert.deepEqual(calls.remove, []);
  assert.equal(objects.size, 2);
});

test("discardReplayCopies: removes the copies it is given and never throws", async () => {
  const { storage, calls } = fakeStorage([]);
  await discardReplayCopies(storage, []);
  assert.deepEqual(calls.remove, [], "nothing to remove means no call");

  await discardReplayCopies(storage, [`${USER}/references/x.mp3`]);
  assert.deepEqual(calls.remove, [[`${USER}/references/x.mp3`]]);

  const failing: ReplayStorage = {
    ...storage,
    async remove() {
      throw new Error("storage down");
    },
  };
  await assert.doesNotReject(discardReplayCopies(failing, [`${USER}/references/y.mp3`]));
});
