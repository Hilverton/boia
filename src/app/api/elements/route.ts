import { NextResponse } from "next/server";
import * as z from "zod";

import { requireUser } from "@/lib/dal";
import {
  ELEMENT_COLUMNS,
  ELEMENT_KINDS,
  ELEMENT_STATUSES,
  IMAGE_COLUMNS,
  defaultHandle,
  groupImagesByElement,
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

const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  version: z.string().trim().min(1).max(10).optional().default("01"),
  handle: z.string().optional(),
  kind: z.enum(ELEMENT_KINDS),
  status: z.enum(ELEMENT_STATUSES).optional().default("Sem status"),
  description: z.string().max(1000).optional(),
  images: z.array(z.string()).max(8).optional().default([]),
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

export async function GET() {
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("elements")
      .select(ELEMENT_COLUMNS)
      .eq("owner_id", user.userId)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;

    const rows = (data ?? []) as ElementRow[];
    const ids = rows.map((row) => row.id);
    let imageRows: ElementImageRow[] = [];
    if (ids.length > 0) {
      const { data: images, error: imagesError } = await admin
        .from("element_images")
        .select(IMAGE_COLUMNS)
        .in("element_id", ids);
      if (imagesError) throw imagesError;
      imageRows = (images ?? []) as ElementImageRow[];
    }

    let links: Array<{ element_id: string; project_id: string }> = [];
    if (ids.length > 0) {
      const { data: linkRows, error: linksError } = await admin
        .from("project_elements")
        .select("element_id, project_id")
        .in("element_id", ids);
      if (linksError) throw linksError;
      links = (linkRows ?? []) as Array<{ element_id: string; project_id: string }>;
    }
    const projectIdsByElement = new Map<string, string[]>();
    for (const link of links) {
      const list = projectIdsByElement.get(link.element_id) ?? [];
      list.push(link.project_id);
      projectIdsByElement.set(link.element_id, list);
    }

    // Paths are signed in one batch; the elements were already filtered by owner_id.
    const urls = await signElementPaths(
      user.userId,
      imageRows.map((image) => image.storage_path),
    );
    const grouped = groupImagesByElement(imageRows);
    const elements = rows.map((row) =>
      toElementTag(row, grouped.get(row.id) ?? [], urls, projectIdsByElement.get(row.id) ?? []),
    );

    return NextResponse.json({ elements }, { headers: NO_STORE });
  } catch (error) {
    log("elements: load failed", error);
    return jsonError("Não foi possível carregar os elementos.", 500);
  }
}

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return jsonError("Não autenticado.", 401);

  // Requiring JSON forces a CORS preflight for cross-site callers.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError("Dados do elemento inválidos.", 415);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Dados do elemento inválidos.", 400);
  }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return jsonError("Dados do elemento inválidos.", 400);

  const { name, version, kind, status, description, images } = parsed.data;
  const handle = parsed.data.handle ?? defaultHandle(name);
  if (!isValidHandle(handle)) return jsonError("Identificador inválido.", 400);
  if (images.length > 8) return jsonError("Máximo de 8 imagens.", 400);

  const prepared = prepareImages(images);
  if (!prepared) return jsonError("Imagem inválida.", 400);

  const admin = createAdminClient();
  const { data: created, error: insertError } = await admin
    .from("elements")
    .insert({
      owner_id: user.userId,
      name,
      version,
      handle,
      trigger_tag: `@${handle}`,
      kind,
      status,
      description: description ?? null,
    })
    .select(ELEMENT_COLUMNS)
    .single();

  if (insertError) {
    if (isUniqueViolation(insertError)) {
      return jsonError("Já existe um elemento com esse identificador.", 409);
    }
    log("elements: create failed", insertError);
    return jsonError("Não foi possível salvar o elemento.", 500);
  }
  if (!created) {
    return jsonError("Não foi possível salvar o elemento.", 500);
  }

  let imageRows: ElementImageRow[] = [];
  let uploadedPaths: string[] = [];
  try {
    if (prepared.length > 0) {
      uploadedPaths = await uploadElementImages(user.userId, created.id, prepared);
      const { data: inserted, error: imagesError } = await admin
        .from("element_images")
        .insert(
          uploadedPaths.map((path, index) => ({
            element_id: created.id,
            storage_path: path,
            thumb_path: null,
            is_cover: index === 0,
            sort_order: index,
          })),
        )
        .select(IMAGE_COLUMNS);
      if (imagesError) throw imagesError;
      imageRows = (inserted ?? []) as ElementImageRow[];
    }
  } catch (error) {
    log("elements: image save failed", error);
    await removeElementObjects(uploadedPaths, user.userId);
    const { error: deleteError } = await admin
      .from("elements")
      .delete()
      .eq("id", created.id)
      .eq("owner_id", user.userId);
    if (deleteError) log("elements: rollback delete failed", deleteError);
    return jsonError("Não foi possível salvar o elemento.", 500);
  }

  const urls = await signElementPaths(
    user.userId,
    imageRows.map((image) => image.storage_path),
  );
  const element = toElementTag(created as ElementRow, groupImagesByElement(imageRows).get(created.id) ?? [], urls);
  return NextResponse.json({ element }, { status: 201, headers: NO_STORE });
}
