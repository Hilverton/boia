import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_UPLOAD_LABEL_LENGTH,
  normalizeUploadLabel,
  parseUploadDuration,
  toUploadItem,
  validateUploadBytes,
  type UploadRow,
} from "./uploads.ts";

const USER = "11111111-1111-1111-1111-111111111111";
const UPLOAD = "22222222-2222-2222-2222-222222222222";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
]);
const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
const WEBM = new Uint8Array([
  0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02, 0x77, 0x65, 0x62, 0x6d,
]);
const MP3_ID3 = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0x00, 0x00]);
const MP3_FRAME = new Uint8Array([0xff, 0xfb, 0x90, 0x00]);

test("validateUploadBytes: reconhece imagem, vídeo e MP3 pelos magic bytes", () => {
  const png = validateUploadBytes(PNG);
  assert.equal(png.ok, true);
  if (png.ok) {
    assert.equal(png.kind, "image");
    assert.equal(png.file.mime, "image/png");
    assert.equal(png.file.ext, "png");
  }

  const jpeg = validateUploadBytes(JPEG);
  assert.equal(jpeg.ok, true);
  if (jpeg.ok) assert.equal(jpeg.file.mime, "image/jpeg");

  const webp = validateUploadBytes(WEBP);
  assert.equal(webp.ok, true);
  if (webp.ok) assert.equal(webp.file.mime, "image/webp");

  const mp4 = validateUploadBytes(MP4);
  assert.equal(mp4.ok, true);
  if (mp4.ok) {
    assert.equal(mp4.kind, "video");
    assert.equal(mp4.file.mime, "video/mp4");
    assert.equal(mp4.file.ext, "mp4");
  }

  const webm = validateUploadBytes(WEBM);
  assert.equal(webm.ok, true);
  if (webm.ok) assert.equal(webm.file.mime, "video/webm");

  const id3 = validateUploadBytes(MP3_ID3);
  assert.equal(id3.ok, true);
  if (id3.ok) {
    assert.equal(id3.kind, "audio");
    assert.equal(id3.file.mime, "audio/mpeg");
    assert.equal(id3.file.ext, "mp3");
  }

  const frame = validateUploadBytes(MP3_FRAME);
  assert.equal(frame.ok, true);
  if (frame.ok) assert.equal(frame.kind, "audio");
});

test("validateUploadBytes: recusa vazio, tipo desconhecido e limites por tipo", () => {
  assert.deepEqual(validateUploadBytes(new Uint8Array()), { ok: false, reason: "empty" });
  assert.deepEqual(validateUploadBytes(new TextEncoder().encode("hello")), {
    ok: false,
    reason: "unsupported",
  });

  const largeImage = new Uint8Array(5 * 1024 * 1024 + 1);
  largeImage.set(PNG);
  assert.deepEqual(validateUploadBytes(largeImage), { ok: false, reason: "image-too-large" });

  const largeAudio = new Uint8Array(4 * 1024 * 1024 + 1);
  largeAudio.set(MP3_ID3);
  assert.deepEqual(validateUploadBytes(largeAudio), { ok: false, reason: "audio-too-large" });

  const largeVideo = new Uint8Array(25 * 1024 * 1024 + 1);
  largeVideo.set(MP4);
  assert.deepEqual(validateUploadBytes(largeVideo), { ok: false, reason: "video-too-large" });
});

test("normalizeUploadLabel: limpa espaços/controle, limita a 200 e tem fallback por tipo", () => {
  assert.equal(normalizeUploadLabel("  minha\n  foto.jpg  ", "image"), "minha foto.jpg");
  assert.equal(normalizeUploadLabel("", "image"), "Imagem");
  assert.equal(normalizeUploadLabel("   ", "video"), "Vídeo");
  assert.equal(normalizeUploadLabel(null, "audio"), "Áudio");

  const long = "a".repeat(MAX_UPLOAD_LABEL_LENGTH + 50);
  assert.equal(Array.from(normalizeUploadLabel(long, "image")).length, MAX_UPLOAD_LABEL_LENGTH);
});

test("parseUploadDuration: aceita duração finita e não negativa; resto vira null", () => {
  assert.equal(parseUploadDuration("12.5"), 12.5);
  assert.equal(parseUploadDuration("0"), 0);
  assert.equal(parseUploadDuration(""), null);
  assert.equal(parseUploadDuration("-1"), null);
  assert.equal(parseUploadDuration("abc"), null);
  assert.equal(parseUploadDuration("999999"), null);
  assert.equal(parseUploadDuration(null), null);
});

test("toUploadItem: mapeia linha e URL assinada para o tipo público", () => {
  const base = {
    id: UPLOAD,
    owner_id: USER,
    kind: "image",
    label: "foto.png",
    storage_path: `${USER}/${UPLOAD}.png`,
    mime_type: "image/png",
    size_bytes: 1234,
    duration_seconds: null,
    created_at: "2026-12-15T12:00:00.000Z",
  } satisfies UploadRow;

  const item = toUploadItem(base, "https://example.test/signed");
  assert.deepEqual(item, {
    id: UPLOAD,
    kind: "image",
    label: "foto.png",
    url: "https://example.test/signed",
    mimeType: "image/png",
    createdAt: "2026-12-15T12:00:00.000Z",
  });

  const video = toUploadItem(
    { ...base, kind: "video", mime_type: "video/mp4", duration_seconds: 9.5 },
    "https://example.test/video",
  );
  assert.equal(video.kind, "video");
  assert.equal(video.durationSeconds, 9.5);
});
