// Download de um link público para `import_media`. A regra de destino fica em media-import-pure.ts;
// aqui o DNS é resolvido, cada endereço é checado e a conexão vai só para o IP já validado
// (sem DNS de novo, para barrar rebinding). O corpo é lido com teto e o tipo vem dos bytes.
// Nunca se loga a URL, o IP resolvido ou o corpo da resposta.

import type { LookupAddress, LookupOptions } from "node:dns";
import { lookup } from "node:dns/promises";
import type { IncomingMessage } from "node:http";
import { request as httpsRequest, type RequestOptions } from "node:https";
import { isIP, type LookupFunction } from "node:net";

import {
  checkImportUrl,
  declaredTooLarge,
  IMPORT_MAX_REDIRECTS,
  IMPORT_MESSAGES,
  IMPORT_TIMEOUT_MS,
  isPublicAddress,
  MAX_UPLOAD_BYTES,
  REDIRECT_STATUSES,
  resolveRedirect,
  statusMessage,
} from "./media-import-pure.ts";

export type ImportDownload = { ok: true; bytes: Uint8Array } | { ok: false; message: string };

type Resolved = { ok: true; address: string; family: number } | { ok: false; message: string };

type Step =
  | { kind: "redirect"; location: string }
  | { kind: "bytes"; bytes: Uint8Array }
  | { kind: "error"; message: string };

/** Endereço já escolhido: o `lookup` devolve só este, sem consultar o DNS de novo. */
function pinnedLookup(address: string, family: number): LookupFunction {
  const pinned = (
    _hostname: string,
    options: LookupOptions,
    callback: (error: NodeJS.ErrnoException | null, ...rest: unknown[]) => void,
  ) => {
    if (options.all) callback(null, [{ address, family }]);
    else callback(null, address, family);
  };
  return pinned as unknown as LookupFunction;
}

/** Espera `promise`, mas rejeita assim que `signal` dispara; cobre DNS, que não aceita sinal. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("aborted"));
      return;
    }
    const onAbort = () => reject(new Error("aborted"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

/** Resolve o host para um endereço público. Um único endereço não público recusa o link inteiro. */
async function resolvePublic(
  hostname: string,
  literal: string | null,
  signal: AbortSignal,
): Promise<Resolved> {
  if (literal !== null) {
    return { ok: true, address: literal, family: isIP(literal) };
  }
  let records: LookupAddress[];
  try {
    records = await untilAborted(lookup(hostname, { all: true }), signal);
  } catch {
    if (signal.aborted) return { ok: false, message: IMPORT_MESSAGES.timeout };
    return { ok: false, message: IMPORT_MESSAGES.resolve };
  }
  if (records.length === 0) return { ok: false, message: IMPORT_MESSAGES.resolve };
  if (!records.every((record) => isPublicAddress(record.address))) {
    return { ok: false, message: IMPORT_MESSAGES.notPublic };
  }
  const [first] = records;
  return { ok: true, address: first.address, family: first.family };
}

/** Lê a resposta: redireciona, recusa status fora de 2xx, ou junta os bytes até o teto. */
function readResponse(res: IncomingMessage): Promise<Step> {
  const status = res.statusCode ?? 0;
  const location = res.headers.location;
  // destroy, e não resume: o corpo desses dois ramos não interessa e, drenado, ficaria fora do teto
  // e do tempo limite. A conexão não é reaproveitada (agent: false).
  if (REDIRECT_STATUSES.has(status) && typeof location === "string") {
    res.destroy();
    return Promise.resolve({ kind: "redirect", location });
  }
  if (status < 200 || status > 299) {
    res.destroy();
    return Promise.resolve({ kind: "error", message: statusMessage(status) });
  }
  const declared = res.headers["content-length"];
  if (declaredTooLarge(typeof declared === "string" ? declared : null, MAX_UPLOAD_BYTES)) {
    res.destroy();
    return Promise.resolve({ kind: "error", message: IMPORT_MESSAGES.tooLarge });
  }

  return (async (): Promise<Step> => {
    const chunks: Buffer[] = [];
    let total = 0;
    try {
      for await (const chunk of res) {
        const buffer = chunk as Buffer;
        total += buffer.byteLength;
        if (total > MAX_UPLOAD_BYTES) {
          res.destroy();
          return { kind: "error", message: IMPORT_MESSAGES.tooLarge };
        }
        chunks.push(buffer);
      }
    } catch {
      return { kind: "error", message: IMPORT_MESSAGES.network };
    }
    return { kind: "bytes", bytes: new Uint8Array(Buffer.concat(chunks)) };
  })();
}

/** Uma requisição GET ao IP validado. Sem agente de conexão reaproveitada: cada hop conecta de novo. */
function fetchOnce(url: URL, resolved: { address: string; family: number }, signal: AbortSignal) {
  return new Promise<Step>((resolve) => {
    const options: RequestOptions = {
      method: "GET",
      agent: false,
      headers: {
        Accept: "*/*",
        "Accept-Encoding": "identity",
        "User-Agent": "palette-studio-media-import",
      },
      lookup: pinnedLookup(resolved.address, resolved.family),
      signal,
    };
    const req = httpsRequest(url, options, (res) => {
      readResponse(res).then(resolve, () => resolve({ kind: "error", message: IMPORT_MESSAGES.network }));
    });
    req.on("error", () => resolve({ kind: "error", message: IMPORT_MESSAGES.network }));
    req.end();
  });
}

/**
 * Baixa um link público e devolve os bytes, sem decidir o tipo. Cada salto (o primeiro e cada
 * redirecionamento) passa por toda a checagem: https, porta, credenciais, IP público de todos os
 * endereços e conexão só ao IP validado. Tempo total de 30 s; o corpo para ao passar de 25 MB.
 */
export async function downloadPublicMedia(rawUrl: string): Promise<ImportDownload> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), IMPORT_TIMEOUT_MS);
  try {
    let current = rawUrl;
    for (let hops = 0; ; hops += 1) {
      const target = checkImportUrl(current);
      if (!target.ok) return { ok: false, message: target.message };

      const resolved = await resolvePublic(target.url.hostname, target.literal, controller.signal);
      if (!resolved.ok) return { ok: false, message: resolved.message };

      const step = await fetchOnce(target.url, resolved, controller.signal);
      if (controller.signal.aborted) return { ok: false, message: IMPORT_MESSAGES.timeout };
      if (step.kind === "error") return { ok: false, message: step.message };
      if (step.kind === "bytes") return { ok: true, bytes: step.bytes };

      if (hops >= IMPORT_MAX_REDIRECTS) return { ok: false, message: IMPORT_MESSAGES.redirects };
      const next = resolveRedirect(target.url, step.location);
      if (next === null) return { ok: false, message: IMPORT_MESSAGES.invalidUrl };
      current = next.href;
    }
  } catch {
    if (controller.signal.aborted) return { ok: false, message: IMPORT_MESSAGES.timeout };
    return { ok: false, message: IMPORT_MESSAGES.network };
  } finally {
    clearTimeout(timer);
  }
}
