import { ATTACHMENT_PATTERN } from "./attachments.ts";
import type { ImageFacts } from "./runware/constraints.ts";

// Enough prefix for the RIFF/JPEG/PNG headers (including the usual JPEG APP segments)
// without decoding a whole multi-megabyte attachment. Multiple of four chars.
const HEADER_CHARS = 64 * 1024;

/** Decodes only the leading bytes of a base64 payload; invalid base64 yields null. */
function decodePrefix(base64: string): Uint8Array | null {
  const ceiling = Math.min(base64.length, HEADER_CHARS);
  const chars = ceiling - (ceiling % 4);
  if (chars === 0) return null;
  try {
    const decoded = atob(base64.slice(0, chars));
    const bytes = new Uint8Array(decoded.length);
    for (let index = 0; index < decoded.length; index += 1) {
      bytes[index] = decoded.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

/** Decoded length from the base64 character count and its trailing padding. */
function decodedLength(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

function tag(bytes: Uint8Array, start: number, text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[start + index] !== text.charCodeAt(index)) return false;
  }
  return true;
}

function pngFacts(bytes: Uint8Array): Pick<ImageFacts, "width" | "height"> | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 24) return null;
  for (let index = 0; index < signature.length; index += 1) {
    if (bytes[index] !== signature[index]) return null;
  }
  if (!tag(bytes, 12, "IHDR")) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function isStartOfFrame(marker: number): boolean {
  return (
    marker >= 0xc0 &&
    marker <= 0xcf &&
    marker !== 0xc4 && // DHT
    marker !== 0xc8 && // JPG
    marker !== 0xcc // DAC
  );
}

function jpegFacts(bytes: Uint8Array): Pick<ImageFacts, "width" | "height"> | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length) break;
    const marker = bytes[offset];
    offset += 1;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9) break;
    if (offset + 2 > bytes.length) break;
    const length = (bytes[offset] << 8) | bytes[offset + 1];
    if (length < 2) break;
    if (isStartOfFrame(marker)) {
      // precision, height (2 bytes), width (2 bytes) follow the segment length
      if (offset + 7 > bytes.length) return null;
      const height = (bytes[offset + 3] << 8) | bytes[offset + 4];
      const width = (bytes[offset + 5] << 8) | bytes[offset + 6];
      return width > 0 && height > 0 ? { width, height } : null;
    }
    offset += length;
  }
  return null;
}

function webpFacts(bytes: Uint8Array): Pick<ImageFacts, "width" | "height"> | null {
  if (bytes.length < 30 || !tag(bytes, 0, "RIFF") || !tag(bytes, 8, "WEBP")) return null;
  if (tag(bytes, 12, "VP8X")) {
    const width = bytes[24] | (bytes[25] << 8) | (bytes[26] << 16);
    const height = bytes[27] | (bytes[28] << 8) | (bytes[29] << 16);
    return { width: width + 1, height: height + 1 };
  }
  if (tag(bytes, 12, "VP8L")) {
    if (bytes[20] !== 0x2f) return null;
    const bits =
      (bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24)) >>> 0;
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (tag(bytes, 12, "VP8 ")) {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    const width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
    const height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  return null;
}

/**
 * Reads the decoded byte count and the pixel dimensions of an attached image
 * data URL. Only the three formats accepted by `ATTACHMENT_PATTERN` are read;
 * anything malformed or unrecognized has no facts and returns null.
 */
export function imageFactsFromDataUrl(dataUrl: string): ImageFacts | null {
  if (typeof dataUrl !== "string" || !ATTACHMENT_PATTERN.test(dataUrl)) return null;
  const comma = dataUrl.indexOf(",");
  const base64 = dataUrl.slice(comma + 1);
  const bytes = decodedLength(base64);
  if (!Number.isFinite(bytes) || bytes <= 0) return null;

  const header = decodePrefix(base64);
  if (!header) return null;

  let facts: Pick<ImageFacts, "width" | "height"> | null;
  if (dataUrl.startsWith("data:image/png;")) facts = pngFacts(header);
  else if (dataUrl.startsWith("data:image/jpeg;")) facts = jpegFacts(header);
  else if (dataUrl.startsWith("data:image/webp;")) facts = webpFacts(header);
  else return null;
  if (!facts) return null;

  return { bytes, width: facts.width, height: facts.height };
}
