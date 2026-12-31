import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { ownsAudioPaths } from "./audio-references.ts";
import { ownsVideoPaths } from "./video-reference-uploads.ts";
import {
  buildRecreateRequest,
  discardReplayCopies,
  imageMimeFromPath,
  isOwnStoragePath,
  planRecreate,
  RECREATE_COPY_ERROR,
  RECREATE_INSUFFICIENT_ERROR,
  RECREATE_NOT_READY_ERROR,
  RECREATE_READ_ERROR,
  RECREATE_UNSUPPORTED_TYPE_ERROR,
  type RecreatePlanResult,
  type RecreateSource,
  type ReplayStorage,
  type VideoReplayPlan,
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
const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 1, 2]);

function attachmentPath(ext = "png", owner = USER): string {
  return `${owner}/references/${randomUUID()}.${ext}`;
}

function audioPath(owner = USER): string {
  return `${owner}/references/${randomUUID()}.mp3`;
}

function videoPath(ext = "mp4", owner = USER): string {
  return `${owner}/references/${randomUUID()}.${ext}`;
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

function imageRow(params: unknown, overrides: Partial<RecreateSource> = {}): RecreateSource {
  return {
    type: "image",
    status: "ready",
    prompt: PROMPT,
    negative_prompt: null,
    model_key: MODEL,
    aspect_ratio: "16:9",
    project_id: PROJECT,
    quality: "2K",
    params,
    ...overrides,
  };
}

/** The video plan of a row that must plan; fails the test when it refuses or plans an image. */
function videoPlanOf(planned: RecreatePlanResult): VideoReplayPlan {
  assert.equal(planned.ok, true);
  if (!planned.ok || planned.plan.kind !== "video") throw new Error("a video plan is expected");
  return planned.plan;
}

function dataUrl(mime: string, bytes: Uint8Array): string {
  return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

/** An in-memory bucket that records every call. `failCopyAt` fails the nth copy; `failDownload` a path. */
function fakeStorage(
  initial: Array<[string, Uint8Array]>,
  options: { failCopyAt?: number; failDownload?: string; sizes?: Map<string, number> } = {},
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
      const bytes = objects.get(path);
      const size = options.sizes?.get(path) ?? bytes?.byteLength;
      return { data: bytes ? { size: size ?? 0 } : null, error: null };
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
  const uploadedVideo = videoPath("webm");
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
        ref("Vídeo 2", "video", "attachment", uploadedVideo),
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
    [uploadedVideo, MP4],
  ]);

  const built = await buildRecreateRequest({ row, userId: USER, storage });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const body = built.body;
  assert.equal(built.target, "video");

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
  // Uploaded video goes the same way: copied to a new own path, keeping its extension.
  const videoCopyPaths = body.referenceVideoPaths as string[];
  assert.equal(videoCopyPaths.length, 1);
  assert.notEqual(videoCopyPaths[0], uploadedVideo);
  assert.equal(ownsVideoPaths(USER, videoCopyPaths), true, "the copy is in the caller's video shape");
  assert.equal(videoCopyPaths[0].endsWith(".webm"), true);
  assert.deepEqual(calls.copy, [
    [audio, copyPaths[0]],
    [uploadedVideo, videoCopyPaths[0]],
  ]);
  assert.deepEqual(built.copies, [...copyPaths, ...videoCopyPaths]);
  assert.equal(objects.has(audio), true, "the original audio object is untouched");
  assert.equal(objects.has(uploadedVideo), true, "the original video object is untouched");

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
  assert.equal("referenceVideoPaths" in built.body, false);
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

  for (const path of [
    `${OTHER}/references/${randomUUID()}.mp4`,
    `${USER}/references/${randomUUID()}.mov`,
    `${USER}/references/clip.mp4`,
    `${USER}/references/${randomUUID()}.MP4`,
    `${USER}/images/${randomUUID()}.mp4`,
  ]) {
    const row = videoRow({ references: [ref("Vídeo 1", "video", "attachment", path)] });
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

test("planRecreate: a row that is neither video nor image is refused, and nothing is read", async () => {
  for (const type of ["audio", "", "text"]) {
    const planned = planRecreate(videoRow({}, { type }), USER);
    assert.deepEqual(planned, { ok: false, status: 422, error: RECREATE_UNSUPPORTED_TYPE_ERROR });
  }
  const { storage, calls } = fakeStorage([]);
  const built = await buildRecreateRequest({
    row: videoRow({}, { type: "audio" }),
    userId: USER,
    storage,
  });
  assert.deepEqual(built, { ok: false, status: 422, error: RECREATE_UNSUPPORTED_TYPE_ERROR });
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
  const withoutDuration = videoPlanOf(
    planRecreate(videoRow({ resolution: "1080p" }, { quality: "720p" }), USER),
  );
  assert.equal("duration" in withoutDuration.fields, false);
  assert.equal(withoutDuration.fields.resolution, "1080p");

  const fromQuality = videoPlanOf(planRecreate(videoRow({}, { quality: "720p" }), USER));
  assert.equal("duration" in fromQuality.fields, false);
  assert.equal(fromQuality.fields.resolution, "720p");

  const bare = videoPlanOf(planRecreate(videoRow({ duration: "5" }), USER));
  assert.equal("duration" in bare.fields, false, "a non-number duration is not sent");
  assert.equal("resolution" in bare.fields, false);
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

/** The generate body of an image row, read from a storage that holds nothing. */
async function imageBody(row: RecreateSource): Promise<Record<string, unknown>> {
  const built = await buildRecreateRequest({ row, userId: USER, storage: fakeStorage([]).storage });
  assert.equal(built.ok, true);
  if (!built.ok) throw new Error("an image body is expected");
  return built.body;
}

test("buildRecreateRequest: an image row becomes the generate body: one image, its attachments in order, no frames or audio", async () => {
  const element = `${OTHER}/element-1/front.png`;
  const a1 = attachmentPath("png");
  const a2 = attachmentPath("webp");
  const labelledAsFrame = attachmentPath("jpg");
  const row = imageRow(
    {
      width: 1024,
      height: 1024,
      count: 4,
      modelQuality: "hd",
      references: [
        ref("@Herói", "image", "element", element),
        ref("Anexo 1", "image", "attachment", a1),
        ref("Anexo 2", "image", "attachment", a2),
        ref("Primeiro quadro", "image", "attachment", labelledAsFrame),
      ],
    },
    { quality: "2K", negative_prompt: "sem texto" },
  );
  const { storage, calls, objects } = fakeStorage([
    [a1, PNG],
    [a2, WEBP],
    [labelledAsFrame, JPG],
  ]);

  const built = await buildRecreateRequest({ row, userId: USER, storage });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.target, "image");
  assert.deepEqual(built.body, {
    modelId: MODEL,
    prompt: PROMPT,
    projectId: PROJECT,
    aspectRatio: "16:9",
    count: 1,
    ignoreMissing: false,
    negativePrompt: "sem texto",
    quality: "2K",
    modelQuality: "hd",
    attachments: [
      dataUrl("image/png", PNG),
      dataUrl("image/webp", WEBP),
      dataUrl("image/jpeg", JPG),
    ],
  });
  assert.deepEqual(built.copies, [], "an image replay has no copies");
  assert.deepEqual(calls.copy, [], "an image replay copies nothing");
  assert.deepEqual(calls.remove, []);
  assert.deepEqual(new Set(calls.download), new Set([a1, a2, labelledAsFrame]));
  assert.equal(calls.exists.includes(element), false, "element objects are never checked");
  assert.equal(objects.size, 3, "no object is added to Storage");
});

test("buildRecreateRequest: an image's element references are skipped and their objects never read", async () => {
  const row = imageRow({
    references: [ref("@Herói", "image", "element", `${OTHER}/element-9/front.png`)],
  });
  const { storage, calls } = fakeStorage([]);

  const built = await buildRecreateRequest({ row, userId: USER, storage });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.target, "image");
  assert.equal("attachments" in built.body, false);
  assert.equal(untouched(calls), true);
});

test("planRecreate: an image's foreign, malformed or non-image attachment path refuses before any Storage call", async () => {
  const hostile = [
    `${OTHER}/references/${randomUUID()}.png`,
    `${USER}/../${OTHER}/references/${randomUUID()}.png`,
    `${USER}/references/../../${OTHER}/x.png`,
    `${USER}x/references/${randomUUID()}.png`,
    `${USER}/`,
    `${USER}\\references\\${randomUUID()}.png`,
    `/${USER}/references/${randomUUID()}.png`,
    `${USER}/references/${randomUUID()}.gif`,
    `${USER}/references/clip.mp3`,
  ];
  for (const path of hostile) {
    const row = imageRow({ references: [ref("Anexo 1", "image", "attachment", path)] });
    assert.deepEqual(
      planRecreate(row, USER),
      { ok: false, status: 422, error: RECREATE_INSUFFICIENT_ERROR },
      path,
    );

    const { storage, calls } = fakeStorage([[path, PNG]]);
    const built = await buildRecreateRequest({ row, userId: USER, storage });
    assert.deepEqual(built, { ok: false, status: 422, error: RECREATE_INSUFFICIENT_ERROR }, path);
    assert.equal(untouched(calls), true, `no Storage call for ${path}`);
  }
});

test("buildRecreateRequest: an image's quality is sent only when it is 1K, 2K or 4K; a batch replays as one image", async () => {
  for (const quality of ["1K", "2K", "4K"]) {
    const body = await imageBody(imageRow({ count: 4 }, { quality }));
    assert.equal(body.quality, quality);
    assert.equal(body.count, 1, "each row of a batch is one image");
  }
  for (const quality of ["720p", "", null]) {
    const body = await imageBody(imageRow({}, { quality }));
    assert.equal("quality" in body, false, `quality ${JSON.stringify(quality)} is omitted`);
  }
});

test("buildRecreateRequest: a legacy image row with no params replays from its columns alone", async () => {
  for (const params of [null, undefined, "legado", []]) {
    const { storage, calls } = fakeStorage([]);
    const built = await buildRecreateRequest({
      row: imageRow(params, { quality: "1K" }),
      userId: USER,
      storage,
    });
    assert.equal(built.ok, true, `params ${JSON.stringify(params)}`);
    if (!built.ok) continue;
    assert.equal(built.target, "image");
    assert.deepEqual(built.body, {
      modelId: MODEL,
      prompt: PROMPT,
      projectId: PROJECT,
      aspectRatio: "16:9",
      count: 1,
      ignoreMissing: false,
      quality: "1K",
    });
    assert.deepEqual(built.copies, []);
    assert.equal(untouched(calls), true);
  }
});

test("buildRecreateRequest: an image's modelQuality is replayed only when stored as a non-empty string", async () => {
  assert.equal((await imageBody(imageRow({ modelQuality: "hd" }))).modelQuality, "hd");
  for (const modelQuality of [5, "   ", "", null, ["hd"]]) {
    const body = await imageBody(imageRow({ modelQuality }));
    assert.equal("modelQuality" in body, false, JSON.stringify(modelQuality));
  }
  assert.equal("modelQuality" in (await imageBody(imageRow({}))), false, "absent: model default");
});

test("buildRecreateRequest: the negative prompt of an image is replayed when stored and omitted when not", async () => {
  assert.equal((await imageBody(imageRow({}, { negative_prompt: "sem texto" }))).negativePrompt, "sem texto");
  assert.equal("negativePrompt" in (await imageBody(imageRow({}, { negative_prompt: null }))), false);
});

test("planRecreate: an image row is refused unless ready, and when a field the generate request needs is missing", () => {
  for (const status of ["generating", "failed", "pending"]) {
    assert.deepEqual(planRecreate(imageRow({}, { status }), USER), {
      ok: false,
      status: 422,
      error: RECREATE_NOT_READY_ERROR,
    });
  }
  const broken: Array<Partial<RecreateSource>> = [
    { model_key: null },
    { prompt: "   " },
    { aspect_ratio: null },
    { project_id: null },
  ];
  for (const overrides of broken) {
    assert.deepEqual(planRecreate(imageRow({}, overrides), USER), {
      ok: false,
      status: 422,
      error: RECREATE_INSUFFICIENT_ERROR,
    });
  }
});

test("buildRecreateRequest: an image whose attachment is gone refuses with no download; a failed read refuses with no copy", async () => {
  const gone = attachmentPath("png");
  const missing = fakeStorage([]);
  const refusedMissing = await buildRecreateRequest({
    row: imageRow({ references: [ref("Anexo 1", "image", "attachment", gone)] }),
    userId: USER,
    storage: missing.storage,
  });
  assert.deepEqual(refusedMissing, { ok: false, status: 422, error: RECREATE_INSUFFICIENT_ERROR });
  assert.deepEqual(missing.calls.download, []);

  const first = attachmentPath("png");
  const second = attachmentPath("webp");
  const failing = fakeStorage(
    [
      [first, PNG],
      [second, WEBP],
    ],
    { failDownload: first },
  );
  const refusedRead = await buildRecreateRequest({
    row: imageRow({
      references: [
        ref("Anexo 1", "image", "attachment", first),
        ref("Anexo 2", "image", "attachment", second),
      ],
    }),
    userId: USER,
    storage: failing.storage,
  });
  assert.deepEqual(refusedRead, { ok: false, status: 500, error: RECREATE_READ_ERROR });
  assert.deepEqual(failing.calls.copy, []);
  assert.deepEqual(failing.calls.remove, []);
  assert.equal(failing.objects.size, 2);
});

/** `count` references to the same stored object, as a row written straight to the database can have. */
function repeated(count: number, label: (index: number) => string, kind: string, path: string) {
  return Array.from({ length: count }, (_, index) => ref(label(index), kind, "attachment", path));
}

test("recreate: a list longer than the routes accept is refused before any Storage call, repeats counted", async () => {
  const image = attachmentPath("png");
  const audio = audioPath();
  const video = videoPath();
  const attached = (count: number) => repeated(count, (i) => `Anexo ${i + 1}`, "image", image);
  const audios = (count: number) => repeated(count, (i) => `Áudio ${i + 1}`, "audio", audio);
  const videos = (count: number) => repeated(count, (i) => `Vídeo ${i + 1}`, "video", video);
  const frames = (count: number) => repeated(count, () => "Primeiro quadro", "image", image);
  const ids = (count: number) => Array.from({ length: count }, () => randomUUID());

  const cases: Array<[string, RecreateSource, RecreateSource, string]> = [
    [
      "video attachments",
      videoRow({ references: attached(8) }),
      videoRow({ references: attached(9) }),
      "Muitas imagens anexadas para este modelo.",
    ],
    [
      "image attachments",
      imageRow({ references: attached(8) }),
      imageRow({ references: attached(9) }),
      "Muitas imagens anexadas para este modelo.",
    ],
    [
      "frames",
      videoRow({ references: frames(2) }),
      videoRow({ references: frames(3) }),
      "Máximo de 2 quadros para este modelo.",
    ],
    [
      "audio",
      videoRow({ references: audios(5) }),
      videoRow({ references: audios(6) }),
      "Muitos áudios de referência para este modelo.",
    ],
    [
      "uploaded videos",
      videoRow({ references: videos(8) }),
      videoRow({ references: videos(9) }),
      "Muitos vídeos de referência para este modelo.",
    ],
    [
      "gallery videos",
      videoRow({ referenceVideoIds: ids(8) }),
      videoRow({ referenceVideoIds: ids(9) }),
      "Muitos vídeos de referência para este modelo.",
    ],
  ];

  for (const [name, atLimit, over, error] of cases) {
    assert.equal(planRecreate(atLimit, USER).ok, true, `${name}: the maximum is accepted`);

    assert.deepEqual(planRecreate(over, USER), { ok: false, status: 422, error }, name);
    const { storage, calls } = fakeStorage([
      [image, PNG],
      [audio, MP3],
      [video, MP4],
    ]);
    const built = await buildRecreateRequest({ row: over, userId: USER, storage });
    assert.deepEqual(built, { ok: false, status: 422, error }, name);
    assert.equal(untouched(calls), true, `${name}: no Storage call`);
  }
});

test("recreate: images over the route's total size are refused from metadata, with no download or copy", async () => {
  const first = attachmentPath("png");
  const second = attachmentPath("png");
  const audio = audioPath();
  const error = "Os anexos passam do tamanho máximo.";
  // Two images of 3.4 MB are about 9.07 million base64 characters, over the 9 million of a request.
  const over = new Map([
    [first, 3_400_000],
    [second, 3_400_000],
  ]);
  const under = new Map([
    [first, 3_300_000],
    [second, 3_300_000],
  ]);
  const objects: Array<[string, Uint8Array]> = [
    [first, PNG],
    [second, PNG],
    [audio, MP3],
  ];
  const attachments = [
    ref("Anexo 1", "image", "attachment", first),
    ref("Anexo 2", "image", "attachment", second),
  ];
  const attachmentAndFrame = [
    ref("Primeiro quadro", "image", "attachment", first),
    ref("Anexo 1", "image", "attachment", second),
    ref("Áudio 1", "audio", "attachment", audio),
  ];

  for (const row of [
    imageRow({ references: attachments }),
    videoRow({ references: attachments }),
    videoRow({ references: attachmentAndFrame }),
  ]) {
    const refused = fakeStorage(objects, { sizes: over });
    assert.deepEqual(
      await buildRecreateRequest({ row, userId: USER, storage: refused.storage }),
      { ok: false, status: 422, error },
    );
    assert.deepEqual(refused.calls.download, []);
    assert.deepEqual(refused.calls.copy, []);

    const accepted = fakeStorage(objects, { sizes: under });
    const built = await buildRecreateRequest({ row, userId: USER, storage: accepted.storage });
    assert.equal(built.ok, true);
  }
});

test("recreate: a failed or sizeless metadata lookup refuses with no download", async () => {
  const path = attachmentPath("png");
  const row = imageRow({ references: [ref("Anexo 1", "image", "attachment", path)] });
  const answers: Array<Awaited<ReturnType<ReplayStorage["exists"]>>> = [
    { data: null, error: new Error("storage down") },
    { data: { size: -1 }, error: null },
  ];
  for (const answer of answers) {
    const { storage, calls } = fakeStorage([[path, PNG]]);
    storage.exists = async () => answer;
    const built = await buildRecreateRequest({ row, userId: USER, storage });
    assert.equal(built.ok, false);
    if (built.ok) continue;
    assert.equal(built.status, 500);
    assert.deepEqual(calls.download, []);
  }
});
