import assert from "node:assert/strict";
import test from "node:test";

import { readLimitedBody } from "./webhook-body.ts";

const text = (bytes: Uint8Array | null) => (bytes === null ? null : new TextDecoder().decode(bytes));

test("corpo cru: devolve os bytes exatos dentro do limite", async () => {
  const request = new Request("https://app.exemplo.test/api/webhooks/stripe", { method: "POST", body: '{"a":"ção"}' });
  assert.equal(text(await readLimitedBody(request, 1024)), '{"a":"ção"}');
});

test("corpo acima do limite: null, mesmo sem Content-Length", async () => {
  const chunks = [new Uint8Array(6), new Uint8Array(6)];
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = chunks.shift();
      if (next) controller.enqueue(next);
      else controller.close();
    },
  });
  const request = new Request("https://app.exemplo.test/api/webhooks/stripe", {
    method: "POST",
    body: stream,
    duplex: "half",
  } as RequestInit);
  assert.equal(await readLimitedBody(request, 10), null);
});

test("Content-Length declarado acima do limite: recusa antes de ler", async () => {
  const request = new Request("https://app.exemplo.test/api/webhooks/stripe", {
    method: "POST",
    headers: { "content-length": "999999" },
    body: "pequeno",
  });
  assert.equal(await readLimitedBody(request, 100), null);
});

test("corpo vazio: array vazio, sem erro", async () => {
  const request = new Request("https://app.exemplo.test/api/webhooks/stripe", { method: "POST" });
  assert.equal(text(await readLimitedBody(request, 100)), "");
});
