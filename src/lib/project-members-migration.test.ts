// Confere só o TEXTO das migrações: nenhum banco é usado. A prova no banco é a suíte RLS.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const DIR = new URL("../../supabase/migrations/", import.meta.url);

const sql = readdirSync(DIR)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => readFileSync(new URL(name, DIR), "utf8").replace(/--.*$/gm, ""))
  .join("\n")
  .toLowerCase();

function lastIndex(pattern: RegExp): number {
  return [...sql.matchAll(pattern)].at(-1)?.index ?? -1;
}

test("project_members: a policy de UPDATE é removida e não volta", () => {
  const dropped = lastIndex(/drop policy if exists "members_update_owner" on public\.project_members;/g);
  assert.ok(dropped > lastIndex(/create policy "members_update_owner"/g));
});

test("project_members: UPDATE é revogado de authenticated depois de todo GRANT", () => {
  const revoked = lastIndex(/revoke update on public\.project_members from authenticated;/g);
  const granted = lastIndex(/grant [a-z, ]*update[a-z, ]* on public\.project_members\s+to authenticated/g);
  assert.ok(revoked > granted && granted >= 0);
});
