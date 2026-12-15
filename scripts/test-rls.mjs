// Wrapper dos testes de RLS (F5).
//
// Por que existe: `npm test` roda `node --test "src/**/*.test.ts"` e o glob
// alcança `src/rls/*.test.ts`. Os testes de RLS são opt-in (RLS_TEST=1) porque
// escribem no projeto Supabase da nuvem; sem essa flag o arquivo se auto-skip
// e o `npm test` normal nunca toca a nuvem.
//
// Este wrapper e o `RLS_TEST=1` sao Windows-friendly: `RLS_TEST=1 node ...`
// nao funciona no cmd.exe do Windows, entao a flag e setada no ambiente do
// processo filho, que o Node le como `process.env.RLS_TEST`.
//
// Uso: node scripts/test-rls.mjs [args extras para o node --test]
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envFile = resolve(repoRoot, ".env.local");

if (!existsSync(envFile)) {
  console.error(`[test:rls] .env.local nao encontrado em ${envFile}`);
  process.exit(1);
}

const child = spawn(
  process.execPath,
  ["--env-file=.env.local", "--test", "src/rls/*.test.ts", ...process.argv.slice(2)],
  {
    cwd: repoRoot,
    stdio: "inherit",
    env: { ...process.env, RLS_TEST: "1" },
  },
);

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
