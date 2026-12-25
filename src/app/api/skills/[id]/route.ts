import { NextResponse } from "next/server";
import * as z from "zod";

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
  signSkillPaths,
  toSkill,
  type SkillMaterialRow,
  type SkillRow,
} from "@/lib/skills";
import { buildPatchSkillSchema, findDuplicateLabel } from "@/lib/skills-validation";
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

type SkillUpdate = {
  name?: string;
  summary?: string;
  when_to_use?: string | null;
  how_to_use?: string | null;
  expected_output?: string | null;
  output_type?: SkillRow["output_type"];
  preset_prompt?: string | null;
  updated_at?: string;
};

export async function GET(_request: Request, ctx: RouteContext<"/api/skills/[id]">) {
  const t = await getMessages(apiSkillsMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);
  const denied = await requireAccess("skill_read");
  if (denied) return denied;

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError(t.invalidSkill, 400);

  try {
    const admin = createAdminClient();
    const { data: row, error: loadError } = await admin
      .from("skills")
      .select(SKILL_COLUMNS)
      .eq("id", id)
      .eq("owner_id", user.userId)
      .maybeSingle();
    if (loadError) throw loadError;
    if (!row) return jsonError(t.skillNotFound, 404);

    const { data: rows, error: materialsError } = await admin
      .from("skill_materials")
      .select(MATERIAL_COLUMNS)
      .eq("skill_id", id)
      .order("sort_order", { ascending: true });
    if (materialsError) throw materialsError;
    const materials = (rows ?? []) as SkillMaterialRow[];

    const paths = [
      ...(row.cover_path ? [row.cover_path] : []),
      ...materials.map((material) => material.storage_path),
    ];
    const urls = await signSkillPaths(user.userId, paths);
    return NextResponse.json({ skill: toSkill(row as SkillRow, materials, urls) }, { headers: NO_STORE });
  } catch (error) {
    log("skills: load one failed", error);
    return jsonError(t.loadFailed, 500);
  }
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/skills/[id]">) {
  const t = await getMessages(apiSkillsMessages);
  const locale = await getLocale();
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);
  const denied = await requireAccess("skill_write");
  if (denied) return denied;

  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError(t.invalidSkillData, 415);
  }

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError(t.invalidSkill, 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(t.invalidSkillData, 400);
  }
  const parsed = buildPatchSkillSchema(locale).safeParse(body);
  if (!parsed.success) return jsonError(t.invalidSkillData, 400);
  const input = parsed.data;

  const admin = createAdminClient();
  const { data: loaded, error: loadError } = await admin
    .from("skills")
    .select(SKILL_COLUMNS)
    .eq("id", id)
    .eq("owner_id", user.userId)
    .maybeSingle();
  if (loadError) {
    log("skills: patch lookup failed", loadError);
    return jsonError(t.updateFailed, 500);
  }
  if (!loaded) return jsonError(t.skillNotFound, 404);

  const { data: existingRows, error: existingError } = await admin
    .from("skill_materials")
    .select(MATERIAL_COLUMNS)
    .eq("skill_id", id)
    .order("sort_order", { ascending: true });
  if (existingError) {
    log("skills: patch materials lookup failed", existingError);
    return jsonError(t.updateFailed, 500);
  }
  const existing = (existingRows ?? []) as SkillMaterialRow[];

  // keepMaterialIds decides which materials survive and their order; unknown ids are ignored.
  let kept: SkillMaterialRow[];
  if (input.keepMaterialIds !== undefined) {
    kept = [];
    const seen = new Set<string>();
    for (const wanted of input.keepMaterialIds) {
      if (seen.has(wanted)) continue;
      const match = existing.find((material) => material.id === wanted);
      if (!match) continue;
      seen.add(wanted);
      kept.push(match);
    }
  } else {
    kept = [...existing];
  }
  const keptIds = new Set(kept.map((material) => material.id));
  const removed = existing.filter((material) => !keptIds.has(material.id));

  const newMaterials = input.materials ?? [];
  // O zod compara rótulos só dentro de `materials`; aqui comparamos também com
  // os materiais mantidos, para não deixar dois `@ImageN` ambíguos na skill.
  const duplicateLabel = findDuplicateLabel(
    kept.map((material) => material.label),
    newMaterials.map((material) => material.label),
  );
  if (duplicateLabel) {
    return jsonError(t.duplicateLabel(duplicateLabel), 400);
  }
  if (kept.length + newMaterials.length > MAX_SKILL_MATERIALS) {
    return jsonError(t.maxMaterials, 400);
  }
  const prepared = prepareImages(
    newMaterials.map((material) => material.dataUrl),
    MAX_SKILL_MATERIALS,
  );
  if (!prepared) return jsonError(t.invalidImage, 400);

  // undefined = keep the current cover; null = remove it; string = replace it.
  let cover: ReturnType<typeof parseDataUrl> | undefined;
  if (input.coverDataUrl === null) cover = null;
  else if (typeof input.coverDataUrl === "string") {
    cover = parseDataUrl(input.coverDataUrl);
    if (!cover) return jsonError(t.invalidCoverImage, 400);
  }

  const update: SkillUpdate = {};
  if (input.name !== undefined) update.name = input.name;
  if (input.summary !== undefined) update.summary = input.summary;
  if (input.whenToUse !== undefined) update.when_to_use = input.whenToUse;
  if (input.howToUse !== undefined) update.how_to_use = input.howToUse;
  if (input.expectedOutput !== undefined) update.expected_output = input.expectedOutput;
  if (input.outputType !== undefined) update.output_type = input.outputType;
  if (input.presetPrompt !== undefined) update.preset_prompt = input.presetPrompt;
  // The row update (where the unique name can fail) runs before any Storage mutation, so a
  // 409 leaves materials, order and cover exactly as they were.
  update.updated_at = new Date().toISOString();
  const { data: updated, error: updateError } = await admin
    .from("skills")
    .update(update)
    .eq("id", id)
    .eq("owner_id", user.userId)
    .select(SKILL_COLUMNS)
    .maybeSingle();
  if (updateError) {
    if (isUniqueViolation(updateError)) return jsonError(t.nameTaken, 409);
    log("skills: patch update failed", updateError);
    return jsonError(t.updateFailed, 500);
  }
  if (!updated) return jsonError(t.skillNotFound, 404);

  let uploadedPaths: string[] = [];
  let inserted: SkillMaterialRow[] = [];
  let finalCoverPath = updated.cover_path;
  try {
    // Database first (F1): drop the unwanted rows before uploading/inserting,
    // so a 9 -> 8+1 swap stays under the DB limit and a same-label replacement
    // frees the unique slot. A later failure leaves those objects as orphans
    // (cleanup-orphans), never rows pointing at an already deleted object.
    if (removed.length > 0) {
      const { error: deleteError } = await admin
        .from("skill_materials")
        .delete()
        .eq("skill_id", id)
        .in(
          "id",
          removed.map((material) => material.id),
        );
      if (deleteError) throw deleteError;
    }

    if (cover) {
      uploadedPaths = await uploadMediaImages(user.userId, id, [cover], SKILLS_BUCKET, "cover-");
      finalCoverPath = uploadedPaths[0];
    } else if (cover === null) {
      finalCoverPath = null;
    }

    if (prepared.length > 0) {
      const materialPaths = await uploadMediaImages(user.userId, id, prepared, SKILLS_BUCKET);
      uploadedPaths.push(...materialPaths);
      const { data: rows, error: insertError } = await admin
        .from("skill_materials")
        .insert(
          materialPaths.map((path, index) => ({
            skill_id: id,
            label: newMaterials[index].label,
            storage_path: path,
            sort_order: kept.length + index,
          })),
        )
        .select(MATERIAL_COLUMNS);
      if (insertError) throw insertError;
      inserted = (rows ?? []) as SkillMaterialRow[];
    }

    await Promise.all(
      kept.map((material, index) =>
        admin
          .from("skill_materials")
          .update({ sort_order: index })
          .eq("id", material.id)
          .eq("skill_id", id)
          .then((result) => {
            if (result.error) throw result.error;
          }),
      ),
    );

    // Commit point (F2): once cover_path is written nothing below is undone.
    const { error: coverError } = await admin
      .from("skills")
      .update({ cover_path: finalCoverPath })
      .eq("id", id)
      .eq("owner_id", user.userId);
    if (coverError) throw coverError;
  } catch (error) {
    log("skills: patch save failed", error);
    if (inserted.length > 0) {
      const { error: cleanupError } = await admin
        .from("skill_materials")
        .delete()
        .eq("skill_id", id)
        .in(
          "id",
          inserted.map((material) => material.id),
        );
      if (cleanupError) log("skills: patch row cleanup failed", cleanupError);
    }
    await removeMediaObjects(user.userId, uploadedPaths, SKILLS_BUCKET);
    return jsonError(t.updateFailed, 500);
  }

  // Past the commit point: no rollback from here. Obsolete objects are removed
  // after the database writes, and the response is built in memory (F2) with
  // no final read that could throw after the cover was already committed.
  const obsoletePaths = [
    ...removed.map((material) => material.storage_path),
    ...(updated.cover_path && updated.cover_path !== finalCoverPath ? [updated.cover_path] : []),
  ];
  await removeMediaObjects(user.userId, obsoletePaths, SKILLS_BUCKET);

  const finalMaterials = [
    ...kept.map((material, index) => ({ ...material, sort_order: index })),
    ...inserted,
  ].sort((a, b) => a.sort_order - b.sort_order);
  const paths = [
    ...(finalCoverPath ? [finalCoverPath] : []),
    ...finalMaterials.map((material) => material.storage_path),
  ];
  const urls = await signSkillPaths(user.userId, paths);
  const skill = toSkill({ ...updated, cover_path: finalCoverPath }, finalMaterials, urls);
  return NextResponse.json({ skill }, { headers: NO_STORE });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/skills/[id]">) {
  const t = await getMessages(apiSkillsMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError(t.invalidSkill, 400);

  const admin = createAdminClient();
  const { data: found, error: loadError } = await admin
    .from("skills")
    .select("id, cover_path")
    .eq("id", id)
    .eq("owner_id", user.userId)
    .maybeSingle();
  if (loadError) {
    log("skills: delete lookup failed", loadError);
    return jsonError(t.deleteFailed, 500);
  }
  if (!found) return jsonError(t.skillNotFound, 404);

  const { data: materialRows, error: materialsError } = await admin
    .from("skill_materials")
    .select(MATERIAL_COLUMNS)
    .eq("skill_id", id);
  if (materialsError) {
    log("skills: delete materials lookup failed", materialsError);
    return jsonError(t.deleteFailed, 500);
  }

  // Database first: the skill row and its materials go together (ON DELETE CASCADE).
  const { error: deleteError } = await admin
    .from("skills")
    .delete()
    .eq("id", id)
    .eq("owner_id", user.userId);
  if (deleteError) {
    log("skills: delete failed", deleteError);
    return jsonError(t.deleteFailed, 500);
  }

  const paths = [
    ...(found.cover_path ? [found.cover_path] : []),
    ...(materialRows ?? []).map((material) => (material as SkillMaterialRow).storage_path),
  ];
  await removeMediaObjects(user.userId, paths, SKILLS_BUCKET);

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
