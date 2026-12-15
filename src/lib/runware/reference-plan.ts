import type { ElementKind, ElementRef } from "./prompt-refs";

export interface CandidateImage {
  id: string;
  url: string;
  /** Storage path of the image, so the generation can keep a durable reference. */
  path: string;
  sortOrder: number;
  isCover: boolean;
}

export interface CandidateElement {
  id: string;
  handle: string;
  kind: ElementKind;
  images: CandidateImage[];
}

export interface ReferencePlan {
  urls: string[];
  /** Storage paths of the referenced images, in the same order as `urls`. */
  paths: string[];
  refs: ElementRef[];
  missing: string[];
  noImages: string[];
  dropped: string[];
  truncated: boolean;
}

/**
 * Orders an element's images: the cover first, then the rest by ascending
 * sort order, ties broken by id so the result is stable.
 */
function orderedImages(element: CandidateElement): CandidateImage[] {
  return [...element.images].sort((a, b) => {
    if (a.isCover !== b.isCover) return a.isCover ? -1 : 1;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/**
 * Builds the reference image plan for the handles cited in a prompt: which URLs
 * to send, in which order, and which handles could not be satisfied.
 */
export function planReferences(input: {
  handles: string[];
  candidates: CandidateElement[];
  maxItems: number | null;
}): ReferencePlan {
  const { handles, candidates, maxItems } = input;

  const urls: string[] = [];
  const paths: string[] = [];
  const refs: ElementRef[] = [];
  const missing: string[] = [];
  const noImages: string[] = [];
  const dropped: string[] = [];
  let truncated = false;

  for (const handle of handles) {
    const element = candidates.find((candidate) => candidate.handle === handle);
    if (!element) {
      missing.push(handle);
      continue;
    }

    const images = orderedImages(element);
    if (images.length === 0) {
      noImages.push(handle);
      continue;
    }

    const remaining = maxItems === null ? Number.POSITIVE_INFINITY : maxItems - urls.length;
    if (remaining < 1) {
      dropped.push(handle);
      truncated = true;
      continue;
    }

    const count = Math.min(images.length, remaining);
    if (count < images.length) truncated = true;

    refs.push({
      handle: element.handle,
      kind: element.kind,
      imageCount: count,
      firstIndex: urls.length + 1,
    });
    for (const image of images.slice(0, count)) {
      urls.push(image.url);
      paths.push(image.path);
    }
  }

  return { urls, paths, refs, missing, noImages, dropped, truncated };
}
