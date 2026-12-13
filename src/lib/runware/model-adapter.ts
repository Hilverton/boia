import type { RunwareModel } from "@/types";

/** Minimal model shape the UI needs, derived from the public Runware catalog. */
export interface UiModel {
  id: string;
  air: string;
  name: string;
  creator: string;
  type: "image" | "video";
  capabilities: string[];
}

/** Returns null for catalog entries whose output is neither image nor video. */
export function toUiModel(m: RunwareModel): UiModel | null {
  if (m.outputKind !== "image" && m.outputKind !== "video") {
    return null;
  }

  return {
    id: m.id,
    air: m.air,
    name: m.name,
    creator: m.creator && m.creator.trim() !== "" ? m.creator : "Outros",
    type: m.outputKind,
    capabilities: m.capabilities,
  };
}
