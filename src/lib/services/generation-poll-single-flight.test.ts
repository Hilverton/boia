import assert from "node:assert/strict";
import test from "node:test";

import { createSingleFlight } from "./generation-poll-single-flight.ts";

test("single flight: concurrent calls of one key share the run; other keys and later calls run again", async () => {
  const flight = createSingleFlight<string>();
  const runs: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const run = (key: string) => async () => {
    runs.push(key);
    await gate;
    return `${key}:${runs.length}`;
  };

  const calls = [flight("a", run("a")), flight("a", run("a")), flight("b", run("b"))];
  release();
  const results = await Promise.all(calls);
  assert.deepEqual(runs, ["a", "b"]);
  assert.equal(results[0], results[1]);

  await flight("a", run("a"));
  assert.deepEqual(runs, ["a", "b", "a"]);
});

test("single flight: a failed run reaches every caller and frees the key", async () => {
  const flight = createSingleFlight<string>();
  const failing = () => Promise.reject(new Error("boom"));
  const first = flight("a", failing);
  const second = flight("a", failing);
  await assert.rejects(first, /boom/);
  await assert.rejects(second, /boom/);
  assert.equal(await flight("a", async () => "ok"), "ok");

  const throwsAtOnce = () => {
    throw new Error("sync");
  };
  await assert.rejects(flight("b", throwsAtOnce), /sync/);
  assert.equal(await flight("b", async () => "ok"), "ok");
});
