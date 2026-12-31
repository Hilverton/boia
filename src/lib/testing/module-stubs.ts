// Só para testes: deixa o `node --test` importar rotas e Server Actions de verdade.
// Resolve o alias "@/" e troca módulos que precisam de Next, Supabase ou rede por código do teste.
// Chame `stubModules` antes de um `await import()` do módulo testado.

import { existsSync, readFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

type Resolved = { url: string; shortCircuit?: boolean; format?: string; source?: string };
type Hooks = {
  resolve(
    specifier: string,
    context: { parentURL?: string },
    next: (specifier: string, context: { parentURL?: string }) => Resolved,
  ): Resolved;
  load(url: string, context: unknown, next: (url: string, context: unknown) => Resolved): Resolved;
};

// registerHooks ainda não está em @types/node 20; o Node que roda os testes já o tem.
const { registerHooks } = nodeModule as unknown as { registerHooks(hooks: Hooks): void };

const SRC = new URL("../../", import.meta.url);

function sourceFile(base: URL): string | null {
  const path = fileURLToPath(base);
  for (const suffix of ["", ".ts", ".tsx", "/index.ts"]) {
    const candidate = path + suffix;
    if (/\.tsx?$/.test(candidate) && existsSync(candidate)) return pathToFileURL(candidate).href;
  }
  return null;
}

/**
 * `stubs`: especificador → código JS do módulo falso (o estado do teste vai em globalThis).
 * `transformTsx`: converte .tsx em JS, para os testes que renderizam uma página.
 */
export function stubModules(
  stubs: Record<string, string>,
  transformTsx?: (source: string) => string,
): void {
  const all: Record<string, string> = { "server-only": "export {};", ...stubs };
  registerHooks({
    resolve(specifier, context, next) {
      const stub = all[specifier];
      if (stub !== undefined) {
        return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true };
      }
      if (specifier.startsWith("@/")) {
        const url = sourceFile(new URL(specifier.slice(2), SRC));
        if (url) return { url, shortCircuit: true };
      }
      // O pacote `next` não declara "exports": o ESM do Node precisa do .js.
      if (specifier === "next/server" || specifier === "next/link") {
        return next(`${specifier}.js`, context);
      }
      return next(specifier, context);
    },
    load(url, context, next) {
      if (transformTsx && url.endsWith(".tsx")) {
        const source = transformTsx(readFileSync(fileURLToPath(url), "utf8"));
        return { url, format: "module", source, shortCircuit: true };
      }
      return next(url, context);
    },
  });
}

/** next/headers de mentira: lê `globalThis.testHeaders` (um Headers) e não tem cookies. */
export const NEXT_HEADERS_STUB = `
export async function headers() { return globalThis.testHeaders ?? new Headers(); }
export async function cookies() { return { get: () => undefined, getAll: () => [], set: () => {} }; }
`;
