// Skills: colunas do banco (S1), mapeamento para o tipo público e assinatura
// de URLs no bucket privado. Nenhuma função devolve storage_path cru.

import type { Skill, SkillMaterial } from "@/types";
import type { Database } from "@/types/database.types";
import { signMediaPaths } from "./media-upload.ts";

export const SKILLS_BUCKET = "skills";
export const SKILLS_SIGNED_URL_TTL_S = 3600;
export const MAX_SKILL_MATERIALS = 9;
export const SKILL_OUTPUT_TYPES = ["image", "video"] as const;

export const SKILL_COLUMNS =
  "id, owner_id, name, summary, when_to_use, how_to_use, expected_output, output_type, preset_prompt, cover_path, created_at, updated_at";
export const MATERIAL_COLUMNS = "id, skill_id, label, storage_path, sort_order, created_at";

export type SkillRow = Database["public"]["Tables"]["skills"]["Row"];
export type SkillMaterialRow = Database["public"]["Tables"]["skill_materials"]["Row"];

export function groupMaterialsBySkill(rows: SkillMaterialRow[]): Map<string, SkillMaterialRow[]> {
  const grouped = new Map<string, SkillMaterialRow[]>();
  for (const row of rows) {
    const list = grouped.get(row.skill_id) ?? [];
    list.push(row);
    grouped.set(row.skill_id, list);
  }
  for (const list of grouped.values()) {
    list.sort((a, b) => a.sort_order - b.sort_order);
  }
  return grouped;
}

/** Signs cover and material paths in one batch, always under the caller's own folder. */
export async function signSkillPaths(
  userId: string,
  paths: readonly string[],
): Promise<Map<string, string>> {
  return signMediaPaths(userId, paths, SKILLS_BUCKET, SKILLS_SIGNED_URL_TTL_S);
}

function toIso(value: string | null | undefined): string {
  if (!value) return new Date(0).toISOString();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString();
}

/** Maps a DB row and its materials into the public Skill shape (only signed URLs). */
export function toSkill(
  row: SkillRow,
  materials: SkillMaterialRow[],
  urls: ReadonlyMap<string, string>,
): Skill {
  const mapped: SkillMaterial[] = [];
  for (const material of materials) {
    const url = urls.get(material.storage_path);
    if (url) {
      mapped.push({
        id: material.id,
        label: material.label,
        url,
        sortOrder: material.sort_order,
      });
    }
  }

  const coverUrl = row.cover_path ? (urls.get(row.cover_path) ?? null) : null;
  return {
    id: row.id,
    name: row.name,
    summary: row.summary,
    whenToUse: row.when_to_use,
    howToUse: row.how_to_use,
    expectedOutput: row.expected_output,
    outputType: row.output_type,
    presetPrompt: row.preset_prompt,
    coverUrl,
    materials: mapped,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}
