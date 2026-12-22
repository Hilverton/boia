import assert from "node:assert/strict";
import test from "node:test";

import { MAX_RUNNING, QUEUE_WINDOW_MS, queueFullMessage } from "./queue-limit.ts";

test("queue-limit: teto de 10 imagens e 4 vídeos, janela de 30 min", () => {
  assert.equal(MAX_RUNNING.image, 10);
  assert.equal(MAX_RUNNING.video, 4);
  assert.equal(QUEUE_WINDOW_MS, 30 * 60 * 1000);
});

test("queue-limit: 0 em andamento + 10 imagens passa, no limite exato", () => {
  assert.equal(queueFullMessage("image", 0, 10), null);
});

test("queue-limit: 7 em andamento + 4 imagens bloqueia com a mensagem da fila", () => {
  assert.equal(
    queueFullMessage("image", 7, 4),
    "Fila cheia: no máximo 10 imagens em geração ao mesmo tempo (7 em andamento). Aguarde terminar.",
  );
});

test("queue-limit: 10 em andamento + 1 imagem bloqueia", () => {
  assert.notEqual(queueFullMessage("image", 10, 1), null);
});

test("queue-limit: 3 em andamento + 1 vídeo passa", () => {
  assert.equal(queueFullMessage("video", 3, 1), null);
});

test("queue-limit: 4 em andamento + 1 vídeo bloqueia com a mensagem de vídeos", () => {
  assert.equal(
    queueFullMessage("video", 4, 1),
    "Fila cheia: no máximo 4 vídeos em geração ao mesmo tempo (4 em andamento). Aguarde terminar.",
  );
});
