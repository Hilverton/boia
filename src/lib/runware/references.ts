import "server-only";

import {
  ELEMENT_COLUMNS,
  IMAGE_COLUMNS,
  signElementPaths,
  type ElementImageRow,
  type ElementRow,
} from "@/lib/elements";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/types/database.types";

import {
  planReferences,
  type CandidateElement,
  type ReferencePlan,
} from "./reference-plan";
import { extractHandles } from "./prompt-refs";

type ElementKind = Database["public"]["Enums"]["element_kind"];

// The URLs go to a third party and are used within one request: keep them short-lived.
const REFERENCE_URL_TTL_S = 300;

const EMPTY_PLAN: ReferencePlan = {
  urls: [],
  paths: [],
  refs: [],
  missing: [],
  noImages: [],
  dropped: [],
  truncated: false,
};

/**
 * Resolves the `@handle` references cited in a prompt into the signed URLs of
 * the owner's element images, in the order they must be sent as
 * `referenceImages`.
 */
export async function resolveElementReferences(input: {
  userId: string;
  prompt: string;
  maxItems: number | null;
  ttlSeconds?: number;
}): Promise<ReferencePlan> {
  const handles = extractHandles(input.prompt);
  if (handles.length === 0) return { ...EMPTY_PLAN };

  const admin = createAdminClient();

  const { data: elementData, error: elementsError } = await admin
    .from("elements")
    .select(ELEMENT_COLUMNS)
    .eq("owner_id", input.userId)
    .in("handle", handles);
  if (elementsError) throw elementsError;

  const rows = (elementData ?? []) as ElementRow[];
  const elementIds = rows.map((row) => row.id);

  let imageRows: ElementImageRow[] = [];
  if (elementIds.length > 0) {
    const { data: images, error: imagesError } = await admin
      .from("element_images")
      .select(IMAGE_COLUMNS)
      .in("element_id", elementIds);
    if (imagesError) throw imagesError;
    imageRows = (images ?? []) as ElementImageRow[];
  }

  const signed = await signElementPaths(
    input.userId,
    imageRows.map((image) => image.storage_path),
    input.ttlSeconds ?? REFERENCE_URL_TTL_S,
  );

  const candidates: CandidateElement[] = rows.map((row) => ({
    id: row.id,
    handle: row.handle,
    kind: row.kind as ElementKind,
    images: imageRows
      .filter((image) => image.element_id === row.id)
      .flatMap((image) => {
        const url = signed.get(image.storage_path);
        return url
          ? [
              {
                id: image.id,
                url,
                path: image.storage_path,
                sortOrder: image.sort_order,
                isCover: image.is_cover,
              },
            ]
          : [];
      }),
  }));

  return planReferences({
    handles,
    candidates,
    maxItems: input.maxItems,
  });
}
