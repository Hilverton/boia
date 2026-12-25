// Display text of the reference labels stored with a generation ("Anexo 1",
// "Primeiro quadro", "@name"...). The stored values stay pt-BR: replay matches
// the frame labels and older rows keep their text. Only the display is translated.

import type { Locale } from "../i18n/config.ts";
import { referenceLabelMessages } from "../i18n/messages/app-lib-reference-labels.ts";

import { frameImageLabel } from "./runware/frame-images.ts";

/** Numbered labels written by the routes, as stored (pt-BR prefix, then the number). */
const NUMBERED_LABELS = [
  { prefix: "Anexo ", key: "attachment" },
  { prefix: "Áudio ", key: "audio" },
  { prefix: "Vídeo ", key: "video" },
] as const;

/**
 * The text to show for a stored reference label. Frame and numbered labels are
 * translated; element handles (`@name`) and anything unrecognised come back unchanged.
 */
export function referenceLabelText(label: string, locale: Locale = "pt-BR"): string {
  const t = referenceLabelMessages[locale];
  if (label === frameImageLabel(0)) return t.firstFrame;
  if (label === frameImageLabel(1)) return t.lastFrame;
  for (const { prefix, key } of NUMBERED_LABELS) {
    if (!label.startsWith(prefix)) continue;
    const digits = label.slice(prefix.length);
    if (/^\d+$/.test(digits)) return t[key](Number(digits));
  }
  return label;
}
