import assert from "node:assert/strict";
import test from "node:test";

import { downloadPublicMedia } from "./media-import.ts";
import {
  checkImportUrl,
  declaredTooLarge,
  IMPORT_MESSAGES,
  isPublicAddress,
  MAX_UPLOAD_BYTES,
  resolveRedirect,
  uploadRejection,
} from "./media-import-pure.ts";

/** Hosts que nunca podem ser buscados: a checagem de URL tem de recusar todos, sem rede. */
const HOSTILE_URLS = [
  "http://example.com/a.png",
  "https://127.0.0.1/a.png",
  "https://[::1]/a.png",
  "https://[::ffff:10.0.0.1]/a.png",
  "https://169.254.169.254/latest/meta-data",
  "https://2130706433/a.png",
  "https://user:pw@example.com/a.png",
  "https://example.com:8443/a.png",
];

/** Variantes do mesmo ataque: outros nomes de IP, outras faixas e outros esquemas. */
const MORE_HOSTILE_URLS = [
  "https://0x7f.1/a.png",
  "https://127.1/a.png",
  "https://0/a.png",
  "https://0.0.0.0/a.png",
  "https://10.0.0.1/a.png",
  "https://192.168.1.1/a.png",
  "https://172.16.0.1/a.png",
  "https://100.64.0.1/a.png",
  "https://255.255.255.255/a.png",
  "https://224.0.0.1/a.png",
  "https://[::ffff:127.0.0.1]/a.png",
  "https://[::ffff:0.0.0.0]/a.png",
  "https://[0:0:0:0:0:ffff:a00:1]/a.png",
  "https://[::]/a.png",
  "https://[fc00::1]/a.png",
  "https://[fe80::1]/a.png",
  "https://[ff02::1]/a.png",
  "https://[2001:db8::1]/a.png",
  "https://[2002::1]/a.png",
  "https://[2001::1]/a.png",
  "https://[64:ff9b::808:808]/a.png",
  "https://[4000::1]/a.png",
  "https://user@example.com/a.png",
  "https://example.com:444/a.png",
  "ftp://example.com/a.png",
  "file:///etc/passwd",
  "javascript:alert(1)",
  "not a url",
  "",
];

test("checkImportUrl recusa as URLs hostis da especificação", () => {
  for (const url of HOSTILE_URLS) {
    const result = checkImportUrl(url);
    assert.equal(result.ok, false, url);
  }
});

test("checkImportUrl recusa as variantes hostis (outros formatos de IP, esquemas e portas)", () => {
  for (const url of MORE_HOSTILE_URLS) {
    const result = checkImportUrl(url);
    assert.equal(result.ok, false, url);
  }
});

test("checkImportUrl dá a mensagem certa para cada motivo", () => {
  const message = (url: string) => {
    const result = checkImportUrl(url);
    return result.ok ? null : result.message;
  };
  assert.equal(message("http://example.com/a.png"), IMPORT_MESSAGES.notHttps);
  assert.equal(message("https://user:pw@example.com/a.png"), IMPORT_MESSAGES.credentials);
  assert.equal(message("https://example.com:8443/a.png"), IMPORT_MESSAGES.port);
  assert.equal(message("https://127.0.0.1/a.png"), IMPORT_MESSAGES.notPublic);
  assert.equal(message("not a url"), IMPORT_MESSAGES.invalidUrl);
});

test("checkImportUrl não expõe o IP no erro de endereço não público", () => {
  const result = checkImportUrl("https://10.20.30.40/a.png");
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.message.includes("10.20.30.40"), false);
});

test("checkImportUrl aceita https com host por nome, com e sem porta 443", () => {
  for (const url of ["https://example.com/a.png", "https://example.com:443/a.png"]) {
    const result = checkImportUrl(url);
    assert.equal(result.ok, true, url);
    if (result.ok) assert.equal(result.literal, null, url);
  }
});

test("checkImportUrl aceita IP público literal e informa o endereço", () => {
  const v4 = checkImportUrl("https://8.8.8.8/a.png");
  assert.ok(v4.ok);
  if (v4.ok) assert.equal(v4.literal, "8.8.8.8");

  const v6 = checkImportUrl("https://[2606:4700:4700::1111]/a.png");
  assert.ok(v6.ok);
  if (v6.ok) assert.equal(v6.literal, "2606:4700:4700::1111");

  const mapped = checkImportUrl("https://[::ffff:8.8.8.8]/a.png");
  assert.equal(mapped.ok, true);
});

test("isPublicAddress: IPv4 públicos aceitos e bordas das faixas bloqueadas", () => {
  const publicV4 = [
    "1.2.3.4",
    "1.1.1.1",
    "8.8.8.8",
    "100.63.255.255",
    "100.128.0.0",
    "172.15.255.255",
    "172.32.0.0",
    "192.0.1.1",
    "192.167.255.255",
    "192.169.0.0",
    "198.17.255.255",
    "198.20.0.0",
    "203.0.114.5",
    "223.255.255.255",
  ];
  for (const address of publicV4) assert.equal(isPublicAddress(address), true, address);

  const blockedV4 = [
    "0.0.0.0",
    "0.1.2.3",
    "10.0.0.0",
    "10.255.255.255",
    "100.64.0.0",
    "100.127.255.255",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.0",
    "172.31.255.255",
    "192.0.0.1",
    "192.0.2.5",
    "192.168.255.255",
    "198.18.0.0",
    "198.19.255.255",
    "198.51.100.5",
    "203.0.113.5",
    "224.0.0.1",
    "239.255.255.255",
    "240.0.0.1",
    "255.255.255.255",
  ];
  for (const address of blockedV4) assert.equal(isPublicAddress(address), false, address);
});

test("isPublicAddress: IPv6 só no global unicast 2000::/3, sem documentação, 6to4 e Teredo", () => {
  assert.equal(isPublicAddress("2000::"), true);
  assert.equal(isPublicAddress("2001:4860:4860::8888"), true);
  assert.equal(isPublicAddress("3fff:ffff:ffff::1"), true);

  const blocked = [
    "::",
    "::1",
    "2001:db8::1",
    "2002::1",
    "2002:c000:0201::1",
    "2001::1",
    "4000::1",
    "fc00::1",
    "fe80::1",
    "ff02::1",
    "64:ff9b::808:808",
  ];
  for (const address of blocked) assert.equal(isPublicAddress(address), false, address);
});

test("isPublicAddress: IPv4 mapeado em IPv6 segue a regra do IPv4", () => {
  assert.equal(isPublicAddress("::ffff:8.8.8.8"), true);
  assert.equal(isPublicAddress("::ffff:808:808"), true);
  assert.equal(isPublicAddress("::ffff:10.0.0.1"), false);
  assert.equal(isPublicAddress("::ffff:a00:1"), false);
  assert.equal(isPublicAddress("::ffff:127.0.0.1"), false);
  assert.equal(isPublicAddress("0:0:0:0:0:ffff:169.254.169.254"), false);
});

test("isPublicAddress recusa zona, texto que não é IP e vazio", () => {
  assert.equal(isPublicAddress("fe80::1%eth0"), false);
  assert.equal(isPublicAddress("2606:4700:4700::1111%1"), false);
  assert.equal(isPublicAddress("not-an-ip"), false);
  assert.equal(isPublicAddress(""), false);
});

test("resolveRedirect resolve caminho relativo e devolve a URL absoluta para nova checagem", () => {
  const base = new URL("https://cdn.example.com/a/b.png");
  assert.equal(resolveRedirect(base, "/c.png")?.href, "https://cdn.example.com/c.png");
  assert.equal(resolveRedirect(base, "https://other.example.com/d.png")?.href, "https://other.example.com/d.png");
  // Redirecionamento para http ou para IP interno cai na checagem do destino, não aqui.
  const toHttp = resolveRedirect(base, "http://other.example.com/d.png");
  assert.equal(checkImportUrl(toHttp?.href ?? "").ok, false);
  const toLoopback = resolveRedirect(base, "https://127.0.0.1/x.png");
  assert.equal(checkImportUrl(toLoopback?.href ?? "").ok, false);
  assert.equal(resolveRedirect(base, "https://[::"), null);
});

test("declaredTooLarge compara Content-Length com o teto e ignora header ilegível", () => {
  assert.equal(declaredTooLarge(null, 100), false);
  assert.equal(declaredTooLarge("100", 100), false);
  assert.equal(declaredTooLarge("101", 100), true);
  assert.equal(declaredTooLarge(` ${MAX_UPLOAD_BYTES + 1} `, MAX_UPLOAD_BYTES), true);
  assert.equal(declaredTooLarge("abc", 100), false);
  assert.equal(declaredTooLarge("-5", 100), false);
});

test("MAX_UPLOAD_BYTES é o teto de 25 MB de MAX_VIDEO_BYTES", () => {
  assert.equal(MAX_UPLOAD_BYTES, 25 * 1024 * 1024);
});

test("uploadRejection mapeia cada motivo para status e mensagem em português", () => {
  assert.deepEqual(uploadRejection("empty"), { status: 400, message: "O arquivo está vazio." });
  assert.deepEqual(uploadRejection("image-too-large"), {
    status: 413,
    message: "A imagem passa do limite de 5 MB.",
  });
  assert.deepEqual(uploadRejection("video-too-large"), {
    status: 413,
    message: "O vídeo passa do limite de 25 MB.",
  });
  assert.deepEqual(uploadRejection("audio-too-large"), {
    status: 413,
    message: "O áudio passa do limite de 4 MB.",
  });
  assert.equal(uploadRejection("unsupported").status, 415);
});

test("downloadPublicMedia recusa um nome que resolve para loopback, sem conectar", async () => {
  // localhost resolve localmente (hosts do sistema), sem rede: a checagem do endereço barra antes de conectar.
  const result = await downloadPublicMedia("https://localhost/a.png");
  assert.deepEqual(result, { ok: false, message: IMPORT_MESSAGES.notPublic });
});

test("downloadPublicMedia recusa URL hostil antes de qualquer DNS", async () => {
  const result = await downloadPublicMedia("https://user:pw@example.com/a.png");
  assert.deepEqual(result, { ok: false, message: IMPORT_MESSAGES.credentials });
});
