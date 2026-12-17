import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_IMAGE_BYTES,
  ownPaths,
  parseDataUrl,
  removeMediaObjects,
  signMediaPaths,
} from "./media-upload.ts";

const USER = "11111111-1111-1111-1111-111111111111";
const OTHER = "22222222-2222-2222-2222-222222222222";
const BUCKET = "skills";

function dataUrl(mime: string, bytes: number[]): string {
  return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

const PNG = dataUrl("image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = dataUrl("image/jpeg", [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP = dataUrl(
  "image/webp",
  [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50],
);

test("parseDataUrl: aceita png, jpeg e webp com magic bytes corretos", () => {
  assert.equal(parseDataUrl(PNG)?.ext, "png");
  assert.equal(parseDataUrl(JPEG)?.ext, "jpg");
  assert.equal(parseDataUrl(WEBP)?.ext, "webp");
});

test("parseDataUrl: recusa mime fora da lista permitida", () => {
  const gif = dataUrl("image/gif", [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
  assert.equal(parseDataUrl(gif), null);
  assert.equal(parseDataUrl("data:text/plain;base64,aGVsbG8="), null);
});

test("parseDataUrl: recusa magic bytes que não casam com o mime declarado", () => {
  const fakePng = dataUrl("image/png", [0xff, 0xd8, 0xff, 0xe0]);
  assert.equal(parseDataUrl(fakePng), null);
  const truncated = dataUrl("image/png", [0x89, 0x50]);
  assert.equal(parseDataUrl(truncated), null);
});

test("parseDataUrl: recusa payload acima de 5 MB", () => {
  const bytes = new Array<number>(MAX_IMAGE_BYTES + 1).fill(0);
  bytes[0] = 0x89;
  bytes[1] = 0x50;
  bytes[2] = 0x4e;
  bytes[3] = 0x47;
  assert.equal(parseDataUrl(dataUrl("image/png", bytes)), null);
});

test("ownPaths: mantém só o que está sob a pasta do usuário", () => {
  const own = `${USER}/skill/a.png`;
  const paths = [
    own,
    `${OTHER}/skill/b.png`,
    `${USER}-evil/skill/c.png`, // prefixo parecido, mas sem a barra final
    "sem-pasta.png",
  ];
  assert.deepEqual(ownPaths(USER, paths), [own]);
});

test("signMediaPaths: paths de outro usuário são descartados sem chamar o Storage", async () => {
  // Com só paths alheios a função retorna cedo (nenhum createSignedUrls). Se
  // tentasse assinar, o import dinâmico do admin falharia neste teste puro.
  const signed = await signMediaPaths(
    USER,
    [`${OTHER}/skill/b.png`, `${USER}-evil/skill/c.png`, "sem-pasta.png"],
    BUCKET,
    3600,
  );
  assert.equal(signed.size, 0, "um path alheio foi assinado");
});

test("removeMediaObjects: paths de outro usuário são descartados sem chamar o Storage", async () => {
  // Mesma prova da assinatura: com só paths alheios não há remove(), logo o
  // import dinâmico do admin nunca é alcançado e a chamada resolve vazia.
  await removeMediaObjects(USER, [
    `${OTHER}/skill/b.png`,
    `${USER}-evil/skill/c.png`,
    "sem-pasta.png",
  ], BUCKET);
});
