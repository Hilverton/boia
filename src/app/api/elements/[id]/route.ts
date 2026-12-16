import { NextResponse } from "next/server";
import * as z from "zod";

import { requireUser } from "@/lib/dal";
import {
  ELEMENT_COLUMNS,
  ELEMENT_KINDS,
  ELEMENT_STATUSES,
  IMAGE_COLUMNS,
  MAX_ELEMENT_IMAGES,
  isValidHandle,
  prepareImages,
  removeElementObjects,
  signElementPaths,
  toElementTag,
  uploadElementImages,
  type ElementImageRow,
  type ElementRow,
} from "@/lib/elements";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/safe-log";

const NO_STORE = { "Cache-Control": "private, no-store" };

const patchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  version: z.string().trim().min(1).max(10).optional(),
  handle: z.string().optional(),
  kind: z.enum(ELEMENT_KINDS).optional(),
  status: z.enum(ELEMENT_STATUSES).optional(),
  description: z.string().max(1000).nullable().optional(),
  keepImageIds: z.array(z.uuid()).optional(),
  images: z.array(z.string()).max(8).optional(),
});

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

function log(message: string, error: unknown): void {
  logError(message, error);
}

function isUniqueViolation(error: unknown): boolean {
  return !!error && typeof error === "object" && (error as { code?: unknown }).code === "23505";
}

type ElementUpdate = {
  name?: string;
  version?: string;
  handle?: string;
  trigger_tag?: string;
  kind?: ElementRow["kind"];
  status?: ElementRow["status"];
  description?: string | null;
  updated_at?: string;
};

export async function PATCH(request: Request, ctx: RouteContext<"/api/elements/[id]">) {
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

  // Requiring JSON forces a CORS preflight for cross-site callers.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError("Dados do elemento inválidos.", 415);
  }

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError("Elemento inválido.", 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Dados do elemento inválidos.", 400);
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return jsonError("Dados do elemento inválidos.", 400);

  const admin = createAdminClient();
  const { data: loaded, error: loadError } = await admin
    .from("elements")
    .select(ELEMENT_COLUMNS)
    .eq("id", id)
    .eq("owner_id", user.userId)
    .maybeSingle();
  if (loadError) {
    log("elements: patch lookup failed", loadError);
    return jsonError("Não foi possível atualizar o elemento.", 500);
  }
  if (!loaded) return jsonError("Elemento não encontrado.", 404);

  const { data: existing, error: existingError } = await admin
    .from("element_images")
    .select(IMAGE_COLUMNS)
    .eq("element_id", id)
    .order("sort_order", { ascending: true });
  if (existingError) {
    log("elements: patch images lookup failed", existingError);
    return jsonError("Não foi possível atualizar o elemento.", 500);
  }
  const existingImages = (existing ?? []) as ElementImageRow[];

  // keepImageIds decides the surviving images and their order; unknown ids are ignored.
  let kept: ElementImageRow[];
  if (parsed.data.keepImageIds !== undefined) {
    kept = [];
    const seen = new Set<string>();
    for (const wanted of parsed.data.keepImageIds) {
      if (seen.has(wanted)) continue;
      const match = existingImages.find((image) => image.id === wanted);
      if (!match) continue;
      seen.add(wanted);
      kept.push(match);
    }
  } else {
    kept = [...existingImages];
  }
  const keptIds = new Set(kept.map((image) => image.id));
  const removed = existingImages.filter((image) => !keptIds.has(image.id));

  const newImages = parsed.data.images ?? [];
  if (kept.length + newImages.length > MAX_ELEMENT_IMAGES) {
    return jsonError("Máximo de 8 imagens.", 400);
  }
  const prepared = prepareImages(newImages);
  if (!prepared) return jsonError("Imagem inválida.", 400);

  const update: ElementUpdate = {};
  if (parsed.data.name !== undefined) update.name = parsed.data.name;
  if (parsed.data.version !== undefined) update.version = parsed.data.version;
  if (parsed.data.kind !== undefined) update.kind = parsed.data.kind;
  if (parsed.data.status !== undefined) update.status = parsed.data.status;
  if (parsed.data.description !== undefined) update.description = parsed.data.description;
  if (parsed.data.handle !== undefined) {
    if (!isValidHandle(parsed.data.handle)) return jsonError("Identificador inválido.", 400);
    update.handle = parsed.data.handle;
    update.trigger_tag = `@${parsed.data.handle}`;
  }

  // The row update (where the unique handle can fail) runs before any image mutation, so a
  // 409 leaves images, order and cover exactly as they were.
  update.updated_at = new Date().toISOString();
  const { data: updated, error: updateError } = await admin
    .from("elements")
    .update(update)
    .eq("id", id)
    .eq("owner_id", user.userId)
    .select(ELEMENT_COLUMNS)
    .maybeSingle();
  if (updateError) {
    if (isUniqueViolation(updateError)) {
      return jsonError("Já existe um elemento com esse identificador.", 409);
    }
    log("elements: patch update failed", updateError);
    return jsonError("Não foi possível atualizar o elemento.", 500);
  }
  if (!updated) return jsonError("Elemento não encontrado.", 404);

  let uploadedPaths: string[] = [];
  try {
    if (prepared.length > 0) {
      uploadedPaths = await uploadElementImages(user.userId, id, prepared);
    }

    let inserted: ElementImageRow[] = [];
    if (uploadedPaths.length > 0) {
      const { data: rows, error: insertError } = await admin
        .from("element_images")
        .insert(
          uploadedPaths.map((path, index) => ({
            element_id: id,
            storage_path: path,
            thumb_path: null,
            is_cover: false,
            sort_order: kept.length + index,
          })),
        )
        .select(IMAGE_COLUMNS);
      if (insertError) throw insertError;
      inserted = (rows ?? []) as ElementImageRow[];
    }

    // Clear every cover first so the partial unique index never sees two covers at once.
    const { error: resetError } = await admin
      .from("element_images")
      .update({ is_cover: false })
      .eq("element_id", id);
    if (resetError) throw resetError;

    await Promise.all(
      kept.map((image, index) =>
        admin
          .from("element_images")
          .update({ sort_order: index })
          .eq("id", image.id)
          .eq("element_id", id)
          .then((result) => {
            if (result.error) throw result.error;
          }),
      ),
    );

    const finalOrder = [...kept, ...inserted];
    if (finalOrder.length > 0) {
      const { error: coverError } = await admin
        .from("element_images")
        .update({ is_cover: true })
        .eq("id", finalOrder[0].id)
        .eq("element_id", id);
      if (coverError) throw coverError;
    }

    if (removed.length > 0) {
      const { error: deleteError } = await admin
        .from("element_images")
        .delete()
        .eq("element_id", id)
        .in(
          "id",
          removed.map((image) => image.id),
        );
      if (deleteError) throw deleteError;
    }

    await removeElementObjects(
      removed.map((image) => image.storage_path),
      user.userId,
    );

    const { data: finalImages, error: finalError } = await admin
      .from("element_images")
      .select(IMAGE_COLUMNS)
      .eq("element_id", id)
      .order("sort_order", { ascending: true });
    if (finalError) throw finalError;

    const urls = await signElementPaths(
      user.userId,
      (finalImages ?? []).map((image) => (image as ElementImageRow).storage_path),
    );
    const element = toElementTag(
      updated as ElementRow,
      ((finalImages ?? []) as ElementImageRow[]).sort((a, b) => a.sort_order - b.sort_order),
      urls,
    );
    return NextResponse.json({ element }, { headers: NO_STORE });
  } catch (error) {
    log("elements: patch save failed", error);
    if (uploadedPaths.length > 0) {
      // Rows inserted for the new objects must not outlive the objects.
      const { error: cleanupError } = await admin
        .from("element_images")
        .delete()
        .eq("element_id", id)
        .in("storage_path", uploadedPaths);
      if (cleanupError) log("elements: patch row cleanup failed", cleanupError);
    }
    await removeElementObjects(uploadedPaths, user.userId);
    return jsonError("Não foi possível atualizar o elemento.", 500);
  }
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/elements/[id]">) {
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError("Elemento inválido.", 400);

  const admin = createAdminClient();
  const { data: found, error: loadError } = await admin
    .from("elements")
    .select("id")
    .eq("id", id)
    .eq("owner_id", user.userId)
    .maybeSingle();
  if (loadError) {
    log("elements: delete lookup failed", loadError);
    return jsonError("Não foi possível excluir o elemento.", 500);
  }
  if (!found) return jsonError("Elemento não encontrado.", 404);

  const { data: images, error: imagesError } = await admin
    .from("element_images")
    .select(IMAGE_COLUMNS)
    .eq("element_id", id);
  if (imagesError) {
    log("elements: delete images lookup failed", imagesError);
    return jsonError("Não foi possível excluir o elemento.", 500);
  }

  // Database first: if it fails nothing was lost; objects are removed only after the commit.
  const { error: deleteError } = await admin
    .from("elements")
    .delete()
    .eq("id", id)
    .eq("owner_id", user.userId);
  if (deleteError) {
    log("elements: delete failed", deleteError);
    return jsonError("Não foi possível excluir o elemento.", 500);
  }

  await removeElementObjects((images ?? []).map((image) => image.storage_path), user.userId);

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
