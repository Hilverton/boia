// Parte pura da importação por link (`import_media`) e do envio por link (`create_upload`):
// validação do link, classificação de endereços, redirecionamento, limites e mensagens.
// Sem I/O e sem `server-only`, para rodar em `node --test`.

import { BlockList, isIP } from "node:net";

import { MAX_VIDEO_BYTES } from "./runware/video-reference-uploads.ts";
import type { UploadBytesCheck } from "./uploads.ts";

/** Teto do arquivo: o download por link e o tamanho declarado em create_upload (sizeBytes) não passam dele. */
export const MAX_UPLOAD_BYTES = MAX_VIDEO_BYTES;
/** Tempo total de uma importação: DNS, redirecionamentos e leitura do corpo somados. */
export const IMPORT_TIMEOUT_MS = 30_000;
/** Redirecionamentos seguidos no máximo; cada destino passa por toda a checagem de novo. */
export const IMPORT_MAX_REDIRECTS = 3;
export const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

export const IMPORT_MESSAGES = {
  invalidUrl: "URL inválida.",
  notHttps: "Só são aceitos links https.",
  credentials: "O link não pode ter usuário nem senha.",
  port: "Só a porta padrão do https (443) é aceita.",
  notPublic: "O endereço do link não é público.",
  resolve: "Não foi possível resolver o endereço do link.",
  redirects: "O link redirecionou mais de 3 vezes.",
  tooLarge: "O arquivo passa do limite de 25 MB.",
  timeout: "O download demorou mais de 30 s.",
  network: "Não foi possível baixar o arquivo do link.",
} as const;

/** Faixas IPv4 que não são públicas (lista da especificação de `import_media`). */
const BLOCKED_IPV4: ReadonlyArray<readonly [string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

function blockListOf(rules: ReadonlyArray<readonly [string, number]>, type: "ipv4" | "ipv6") {
  const list = new BlockList();
  for (const [network, prefix] of rules) list.addSubnet(network, prefix, type);
  return list;
}

const BLOCKED_V4 = blockListOf(BLOCKED_IPV4, "ipv4");
// Só o global unicast 2000::/3 passa; dentro dele saem a documentação, o 6to4 e o Teredo.
const GLOBAL_UNICAST_V6 = blockListOf([["2000::", 3]], "ipv6");
const EXCLUDED_V6 = blockListOf(
  [
    ["2001:db8::", 32],
    ["2002::", 16],
    ["2001::", 32],
  ],
  "ipv6",
);

/** Endereço IPv4 em texto (`a.b.c.d`) que não cai em nenhuma faixa bloqueada. */
function isPublicIPv4(address: string): boolean {
  return !BLOCKED_V4.check(address, "ipv4");
}

/**
 * Forma canônica do IPv4 mapeado em IPv6 (`::ffff:a.b.c.d`), como o WHATWG URL a escreve
 * (`::ffff:a00:1`). Devolve o IPv4 em texto, ou null quando o endereço não é mapeado.
 */
function mappedIPv4(address: string): string | null {
  let canonical: string;
  try {
    canonical = new URL(`https://[${address}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
  const match = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(canonical);
  if (!match) return null;
  const hi = Number.parseInt(match[1], 16);
  const lo = Number.parseInt(match[2], 16);
  return `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
}

/**
 * Diz se um endereço IP (v4 ou v6, sem zona) é público e pode receber a conexão.
 * IPv4 mapeado em IPv6 segue a regra do IPv4. Texto que não é IP devolve false.
 */
export function isPublicAddress(address: string): boolean {
  if (address.includes("%")) return false;
  const family = isIP(address);
  if (family === 4) return isPublicIPv4(address);
  if (family === 6) {
    const mapped = mappedIPv4(address);
    if (mapped !== null) return isPublicIPv4(mapped);
    return (
      GLOBAL_UNICAST_V6.check(address, "ipv6") && !EXCLUDED_V6.check(address, "ipv6")
    );
  }
  return false;
}

export type ImportUrlCheck =
  | { ok: true; url: URL; literal: string | null }
  | { ok: false; message: string };

/**
 * Valida a URL de importação antes de qualquer rede: https, sem usuário e senha, porta padrão.
 * Quando o host já é IP literal, a mesma regra de endereço público decide aqui. Host com nome
 * devolve `literal: null` e segue para a resolução DNS, que checa cada endereço devolvido.
 * A URL normalizada (WHATWG) é a que vale: `2130706433` e `0x7f.1` viram 127.0.0.1.
 */
export function checkImportUrl(raw: string): ImportUrlCheck {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, message: IMPORT_MESSAGES.invalidUrl };
  }
  if (url.protocol !== "https:") return { ok: false, message: IMPORT_MESSAGES.notHttps };
  if (url.username !== "" || url.password !== "") {
    return { ok: false, message: IMPORT_MESSAGES.credentials };
  }
  if (url.port !== "") return { ok: false, message: IMPORT_MESSAGES.port };

  const host = url.hostname.replace(/^\[(.*)\]$/, "$1");
  if (host === "") return { ok: false, message: IMPORT_MESSAGES.invalidUrl };
  if (isIP(host) !== 0) {
    if (!isPublicAddress(host)) return { ok: false, message: IMPORT_MESSAGES.notPublic };
    return { ok: true, url, literal: host };
  }
  return { ok: true, url, literal: null };
}

/** Destino de um redirecionamento, resolvido contra a URL atual; null quando não é URL. */
export function resolveRedirect(base: URL, location: string): URL | null {
  try {
    return new URL(location, base);
  } catch {
    return null;
  }
}

/** Verdadeiro quando o `Content-Length` declarado já passa do teto. Header ausente ou ilegível: false. */
export function declaredTooLarge(header: string | null, max: number): boolean {
  if (header === null) return false;
  const trimmed = header.trim();
  if (!/^\d+$/.test(trimmed)) return false;
  return Number(trimmed) > max;
}

export type UploadRejectReason = Extract<UploadBytesCheck, { ok: false }>["reason"];

/** Status HTTP e mensagem de cada motivo de recusa dos bytes; usado pelo PUT e pela importação. */
export function uploadRejection(reason: UploadRejectReason): { status: number; message: string } {
  switch (reason) {
    case "empty":
      return { status: 400, message: "O arquivo está vazio." };
    case "image-too-large":
      return { status: 413, message: "A imagem passa do limite de 5 MB." };
    case "video-too-large":
      return { status: 413, message: "O vídeo passa do limite de 25 MB." };
    case "audio-too-large":
      return { status: 413, message: "O áudio passa do limite de 4 MB." };
    case "unsupported":
      return {
        status: 415,
        message: "O arquivo não é uma imagem PNG/JPEG/WebP, um vídeo MP4/WebM ou um áudio MP3.",
      };
  }
}

/** Mensagem para um status HTTP de resposta que não é o arquivo (sem corpo, sem URL). */
export function statusMessage(status: number): string {
  return `O link não devolveu o arquivo (HTTP ${status}).`;
}
