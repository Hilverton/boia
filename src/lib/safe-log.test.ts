import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { logError, sanitizeMessage } from "./safe-log.ts";

test("sanitizeMessage: a Postgres key value is redacted and the rest is kept", () => {
  const out = sanitizeMessage("duplicate key Key (email)=(a@b.com) exists");
  assert.equal(out, "duplicate key Key (email)=([redacted]) exists");
  assert.ok(!out.includes("a@b.com"));
});

test("sanitizeMessage: a bearer token is redacted", () => {
  const out = sanitizeMessage("Bearer abc.def.ghi");
  assert.equal(out, "[redacted]");
  assert.ok(!out.includes("abc.def.ghi"));
});

test("sanitizeMessage: a plain message is unchanged", () => {
  assert.equal(sanitizeMessage("falha ao ler"), "falha ao ler");
});

test("sanitizeMessage: e-mails, JWTs, long keys and UUIDs are redacted", () => {
  assert.equal(sanitizeMessage("user jo@x.io failed"), "user [redacted] failed");
  assert.equal(
    sanitizeMessage("token eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl here"),
    "token [redacted] here",
  );
  assert.equal(sanitizeMessage("key 0123456789abcdefABCDEF0123 end"), "key [redacted] end");
  assert.equal(
    sanitizeMessage("id 550e8400-e29b-41d4-a716-446655440000 gone"),
    "id [redacted] gone",
  );
});

test("sanitizeMessage: a Postgres key value with spaces is redacted", () => {
  const out = sanitizeMessage("Key (name)=(Ana Souza) already exists.");
  assert.equal(out, "Key (name)=([redacted]) already exists.");
  assert.ok(!out.includes("Ana Souza"));
});

test("logError: one console.error line, code first, sanitized message", (t) => {
  const spy = t.mock.method(console, "error", () => {});
  logError("projects: create failed", {
    code: "23505",
    message: 'duplicate key Key (email)=(a@b.com) exists',
    details: "Key (email)=(a@b.com)",
  });
  assert.equal(spy.mock.callCount(), 1);
  assert.deepEqual(spy.mock.calls[0].arguments, [
    "projects: create failed: 23505 - duplicate key Key (email)=([redacted]) exists",
  ]);
});

test("logError: an Error logs its name when it has no code", (t) => {
  const spy = t.mock.method(console, "error", () => {});
  logError("runware: boom", new TypeError("falha ao ler"));
  assert.deepEqual(spy.mock.calls[0].arguments, ["runware: boom: TypeError - falha ao ler"]);
});

test("logError: the code wins over the name, and a multi-line message stays on one line", (t) => {
  const spy = t.mock.method(console, "error", () => {});
  const error = Object.assign(new Error("linha 1\nlinha 2"), { code: "invalid_credentials" });
  logError("auth: failed", error);
  assert.deepEqual(spy.mock.calls[0].arguments, [
    "auth: failed: invalid_credentials - linha 1 linha 2",
  ]);
});

test("logError: a bare string is logged as the message", (t) => {
  const spy = t.mock.method(console, "error", () => {});
  logError("generate: persist failed", "unexpected row count");
  assert.deepEqual(spy.mock.calls[0].arguments, ["generate: persist failed: unexpected row count"]);
});

test("logError: unknown values log as 'unknown'", (t) => {
  const spy = t.mock.method(console, "error", () => {});
  logError("scope", null);
  logError("scope", undefined);
  logError("scope", 42);
  logError("scope", {});
  assert.deepEqual(
    spy.mock.calls.map((call) => call.arguments),
    [["scope: unknown"], ["scope: unknown"], ["scope: unknown"], ["scope: unknown"]],
  );
});

test("logError: the message is truncated to 200 characters", (t) => {
  const spy = t.mock.method(console, "error", () => {});
  const words = "lorem ipsum ".repeat(50);
  logError("scope", { message: words });
  const [line] = spy.mock.calls[0].arguments as [string];
  assert.equal(line, `scope: ${words.slice(0, 200)}`);
  assert.equal(line.length, "scope: ".length + 200);
});

test("logError: a bearer token inside an object message never reaches the line", (t) => {
  const spy = t.mock.method(console, "error", () => {});
  logError("runware: call failed", { message: "Bearer SECRETTOKEN123.456.789 refused" });
  const [line] = spy.mock.calls[0].arguments as [string];
  assert.ok(!line.includes("SECRETTOKEN"));
  assert.equal(line, "runware: call failed: [redacted] refused");
});

// Guard: console.error in the route handlers and server actions must not log an error value.
// Only string literals are allowed, plus `.code` / `.status` reads (codes and HTTP statuses, no content).

type Scan = { args: string[]; end: number } | null;

function splitArguments(source: string, start: number): Scan {
  const args: string[] = [];
  let depth = 0;
  let current = "";
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      let j = i + 1;
      while (j < source.length && source[j] !== ch) j += source[j] === "\\" ? 2 : 1;
      current += source.slice(i, j + 1);
      i = j;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    if (ch === ")" || ch === "]" || ch === "}") {
      if (depth === 0) {
        args.push(current.trim());
        return { args: args.filter((arg) => arg !== ""), end: i };
      }
      depth -= 1;
    }
    if (ch === "," && depth === 0) {
      args.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  return null;
}

const STRING_LITERAL = /^(?:"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`$]*`)$/;
const SAFE_PROPERTY = /^[A-Za-z_$][\w$]*\??\.(?:code|status)$/;

/** Returns the `console.error(` calls whose arguments are not literals or `.code` / `.status` reads. */
function unsafeConsoleErrorCalls(source: string): string[] {
  const hits: string[] = [];
  const needle = "console.error(";
  let from = source.indexOf(needle);
  while (from !== -1) {
    const scan = splitArguments(source, from + needle.length);
    const snippet = source.slice(from, scan ? scan.end + 1 : from + needle.length);
    if (scan === null) {
      hits.push(snippet);
    } else if (scan.args.some((arg) => !STRING_LITERAL.test(arg) && !SAFE_PROPERTY.test(arg))) {
      hits.push(snippet.replace(/\s+/g, " "));
    }
    from = source.indexOf(needle, from + needle.length);
  }
  return hits;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

test("guard: the scanner flags error values and accepts literals and code/status reads", () => {
  assert.deepEqual(unsafeConsoleErrorCalls('console.error("projects: load failed");'), []);
  assert.deepEqual(
    unsafeConsoleErrorCalls('console.error("signup: auth service failure", error.code, error.status);'),
    [],
  );
  assert.equal(
    unsafeConsoleErrorCalls('console.error("projects: load failed", error.message);').length,
    1,
  );
  assert.equal(
    unsafeConsoleErrorCalls(
      'console.error(\n  "runware account: unavailable",\n  error instanceof Error ? error.message : "unknown",\n);',
    ).length,
    1,
  );
  assert.equal(unsafeConsoleErrorCalls('console.error("runware key: rpc failed", rpcError);').length, 1);
});

test("guard: no console.error in src/app/api or src/actions logs an error value", () => {
  const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const files = [
    ...sourceFiles(path.join(srcRoot, "app", "api")),
    ...sourceFiles(path.join(srcRoot, "actions")),
  ];
  assert.ok(files.length > 10, `expected the route and action files, found ${files.length}`);

  const offenders = files.flatMap((file) =>
    unsafeConsoleErrorCalls(readFileSync(file, "utf8")).map(
      (call) => `${path.relative(srcRoot, file)}: ${call}`,
    ),
  );
  assert.deepEqual(offenders, []);
});
