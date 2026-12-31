import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { Readable } from "node:stream";
import test, { mock } from "node:test";

/** A response whose body never ends, like a server that keeps a 404 or a 302 streaming. */
function endlessResponse(statusCode: number, headers: Record<string, string> = {}) {
  const res = new Readable({
    read() {
      // Asynchronous, so a drained response (the regression) fails the assertion instead of
      // spinning the event loop.
      setImmediate(() => this.push(Buffer.alloc(1024)));
    },
  });
  return Object.assign(res, { statusCode, headers });
}

test("downloadPublicMedia destroys redirect and error responses instead of draining them", async (t) => {
  const https = createRequire(import.meta.url)("node:https") as typeof import("node:https");
  const queue: ReturnType<typeof endlessResponse>[] = [];
  const made: ReturnType<typeof endlessResponse>[] = [];
  const respond = (...args: Parameters<typeof endlessResponse>) => {
    const res = endlessResponse(...args);
    made.push(res);
    return res;
  };
  mock.method(https, "request", ((
    _url: URL,
    _options: unknown,
    onResponse: (res: unknown) => void,
  ) => {
    const req = new EventEmitter();
    return Object.assign(req, { end: () => onResponse(queue.shift()) });
  }) as unknown as typeof https.request);
  syncBuiltinESMExports();
  t.after(() => {
    for (const res of made) res.destroy();
    mock.restoreAll();
    syncBuiltinESMExports();
  });

  const { downloadPublicMedia } = await import("./media-import.ts");
  // A literal public address: nothing is resolved and, with `request` replaced, nothing is contacted.
  const url = "https://93.184.216.34/file";

  for (const status of [404, 500, 302]) {
    // 302 without a Location header falls in the non-2xx branch.
    const res = respond(status);
    queue.push(res);
    const result = await downloadPublicMedia(url);
    assert.equal(result.ok, false, `status ${status}`);
    assert.equal(res.destroyed, true, `status ${status}: destroyed`);
  }

  const redirect = respond(302, { location: "/next" });
  const last = respond(404);
  queue.push(redirect, last);
  const result = await downloadPublicMedia(url);
  assert.equal(result.ok, false);
  assert.equal(redirect.destroyed, true, "redirect: destroyed");
  assert.equal(last.destroyed, true);
  assert.equal(queue.length, 0, "the redirect was followed");
});
