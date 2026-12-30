import type { RunwareModel } from "@/types";

import type { Locale } from "../../i18n/config.ts";
import { modelAdapterMessages } from "../../i18n/messages/app-lib-model-adapter.ts";

/** Minimal model shape the UI needs, derived from the public Runware catalog. */
export interface UiModel {
  id: string;
  air: string;
  name: string;
  creator: string;
  type: "image" | "video";
  capabilities: string[];
}

/**
 * Returns null for catalog entries whose output is neither image nor video.
 * `locale` only changes the group name used for models without a creator.
 */
export function toUiModel(m: RunwareModel, locale: Locale = "pt-BR"): UiModel | null {
  if (m.outputKind !== "image" && m.outputKind !== "video") {
    return null;
  }

  return {
    id: m.id,
    air: m.air,
    name: m.name,
    creator:
      m.creator && m.creator.trim() !== "" ? m.creator : modelAdapterMessages[locale].otherCreators,
    type: m.outputKind,
    capabilities: m.capabilities,
  };
}
