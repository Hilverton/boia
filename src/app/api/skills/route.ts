import { NextResponse } from "next/server";

import { requireAccess, requireUser } from "@/lib/dal";
import {
  parseDataUrl,
  prepareImages,
  removeMediaObjects,
  uploadMediaImages,
} from "@/lib/media-upload";
import { logError } from "@/lib/safe-log";
import {
  MAX_SKILL_MATERIALS,
  MATERIAL_COLUMNS,
  SKILLS_BUCKET,
  SKILL_COLUMNS,
  groupMaterialsBySkill,
  signSkillPaths,
  toSkill,
  type SkillMaterialRow,
  type SkillRow,
} from "@/lib/skills";
import { buildCreateSkillSchema } from "@/lib/skills-validation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getLocale, getMessages } from "@/i18n/server";
import { apiSkillsMessages } from "@/i18n/messages/app-api-skills";

const NO_STORE = { "Cache-Control": "private, no-store" };

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

function log(message: string, error: unknown): void {
  logError(message, error);
}

function isUniqueViolation(error: unknown): boolean {
  return !!error && typeof error === "object" && (error as { code?: unknown }).code === "23505";
}

export async function GET() {
  const t = await getMessages(apiSkillsMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);
  const denied = await requireAccess("skill_read");
  if (denied) return denied;

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("skills")
      .select(SKILL_COLUMNS)
      .eq("owner_id", user.userId)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;

    const rows = (data ?? []) as SkillRow[];
    const ids = rows.map((row) => row.id);
    let materialRows: SkillMaterialRow[] = [];
    if (ids.length > 0) {
      const { data: materials, error: materialsError } = await admin
        .from("skill_materials")
        .select(MATERIAL_COLUMNS)
        .in("skill_id", ids)
        .order("sort_order", { ascending: true });
      if (materialsError) throw materialsError;
      materialRows = (materials ?? []) as SkillMaterialRow[];
    }

    const paths = [
      ...rows.filter((row) => !!row.cover_path).map((row) => row.cover_path as string),
      ...materialRows.map((material) => material.storage_path),
    ];
    const urls = await signSkillPaths(user.userId, paths);
    const grouped = groupMaterialsBySkill(materialRows);
    const skills = rows.map((row) => toSkill(row, grouped.get(row.id) ?? [], urls));

    return NextResponse.json({ skills }, { headers: NO_STORE });
  } catch (error) {
    log("skills: load failed", error);
    return jsonError(t.listFailed, 500);
  }
}

export async function POST(request: Request) {
  const t = await getMessages(apiSkillsMessages);
  const locale = await getLocale();
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);
  const denied = await requireAccess("skill_write");
  if (denied) return denied;

  // Requiring JSON forces a CORS preflight for cross-site callers.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError(t.invalidSkillData, 415);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(t.invalidSkillData, 400);
  }
  const parsed = buildCreateSkillSchema(locale).safeParse(body);
  if (!parsed.success) return jsonError(t.invalidSkillData, 400);

  const input = parsed.data;
  const prepared = prepareImages(
    input.materials.map((material) => material.dataUrl),
    MAX_SKILL_MATERIALS,
  );
  if (!prepared) return jsonError(t.invalidImage, 400);

  const cover = input.coverDataUrl ? parseDataUrl(input.coverDataUrl) : null;
  if (input.coverDataUrl && !cover) return jsonError(t.invalidCoverImage, 400);

  const admin = createAdminClient();
  const { data: created, error: insertError } = await admin
    .from("skills")
    .insert({
      owner_id: user.userId,
      name: input.name,
      summary: input.summary,
      when_to_use: input.whenToUse,
      how_to_use: input.howToUse,
      expected_output: input.expectedOutput,
      output_type: input.outputType,
      preset_prompt: input.presetPrompt,
    })
    .select(SKILL_COLUMNS)
    .single();

  if (insertError) {
    if (isUniqueViolation(insertError)) {
      return jsonError(t.nameTaken, 409);
    }
    log("skills: create failed", insertError);
    return jsonError(t.saveFailed, 500);
  }
  if (!created) return jsonError(t.saveFailed, 500);

  let materialRows: SkillMaterialRow[] = [];
  let uploadedPaths: string[] = [];
  let finalRow: SkillRow = created;
  try {
    if (cover) {
      uploadedPaths = await uploadMediaImages(user.userId, created.id, [cover], SKILLS_BUCKET, "cover-");
    }
    const materialPaths =
      prepared.length > 0
        ? await uploadMediaImages(user.userId, created.id, prepared, SKILLS_BUCKET)
        : [];
    uploadedPaths.push(...materialPaths);

    if (materialPaths.length > 0) {
      const { data: inserted, error: materialsError } = await admin
        .from("skill_materials")
        .insert(
          materialPaths.map((path, index) => ({
            skill_id: created.id,
            label: input.materials[index].label,
            storage_path: path,
            sort_order: index,
          })),
        )
        .select(MATERIAL_COLUMNS);
      if (materialsError) throw materialsError;
      materialRows = (inserted ?? []) as SkillMaterialRow[];
    }

    if (uploadedPaths.length > 0) {
      const { error: coverError } = await admin
        .from("skills")
        .update({ cover_path: cover ? uploadedPaths[0] : created.cover_path })
        .eq("id", created.id)
        .eq("owner_id", user.userId);
      if (coverError) throw coverError;
      finalRow = { ...created, cover_path: cover ? uploadedPaths[0] : created.cover_path };
    }
  } catch (error) {
    log("skills: upload failed", error);
    if (materialRows.length > 0) {
      const { error: cleanupError } = await admin
        .from("skill_materials")
        .delete()
        .eq("skill_id", created.id);
      if (cleanupError) log("skills: row cleanup failed", cleanupError);
    }
    await removeMediaObjects(user.userId, uploadedPaths, SKILLS_BUCKET);
    const { error: rollbackError } = await admin
      .from("skills")
      .delete()
      .eq("id", created.id)
      .eq("owner_id", user.userId);
    if (rollbackError) log("skills: rollback delete failed", rollbackError);
    return jsonError(t.saveFailed, 500);
  }

  const paths = [
    ...(finalRow.cover_path ? [finalRow.cover_path] : []),
    ...materialRows.map((material) => material.storage_path),
  ];
  const urls = await signSkillPaths(user.userId, paths);
  const skill = toSkill(finalRow, groupMaterialsBySkill(materialRows).get(created.id) ?? [], urls);
  return NextResponse.json({ skill }, { status: 201, headers: NO_STORE });
}
