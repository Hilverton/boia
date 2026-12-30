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
import {
  classifyHandles,
  mediaCandidates,
  type MediaCounts,
  type PromptHandles,
} from "../media-tags.ts";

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
 * Splits the handles of a prompt into the element handles and the media tags (`@image1`) that name an
 * attached reference. A tag is a media tag unless the owner has an element with that handle. Only the
 * candidates are looked up, so a prompt without media tags costs no query.
 */
export async function classifyPromptHandles(input: {
  userId: string;
  prompt: string;
  counts: MediaCounts;
}): Promise<PromptHandles> {
  const handles = extractHandles(input.prompt);
  const candidates = mediaCandidates(handles, input.counts);
  if (candidates.length === 0) return { elements: handles, media: [] };

  const { data, error } = await createAdminClient()
    .from("elements")
    .select("handle")
    .eq("owner_id", input.userId)
    .in("handle", candidates);
  if (error) throw error;

  const owned = new Set((data ?? []).map((row) => row.handle));
  return classifyHandles(handles, input.counts, owned);
}

/**
 * Resolves the `@handle` references cited in a prompt into the signed URLs of
 * the owner's element images, in the order they must be sent as
 * `referenceImages`. `handles` are the element handles to resolve; by default
 * every `@handle` of the prompt.
 */
export async function resolveElementReferences(input: {
  userId: string;
  prompt: string;
  handles?: readonly string[];
  maxItems: number | null;
  ttlSeconds?: number;
}): Promise<ReferencePlan> {
  const handles = [...(input.handles ?? extractHandles(input.prompt))];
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
