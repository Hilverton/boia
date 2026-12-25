/**
 * Media tags: `@image1`, `@video2`, `@audio1` cite a reference the user attached (an upload or a
 * generation) by its place among the attachments of its kind. The prompt keeps the tag as typed;
 * the server turns it into the label of the model's convention (see `mediaBodyLabel`).
 *
 * Pure: the composer (client) and the generate and video routes (server) read the tags the same way.
 */

export type MediaKind = "image" | "video" | "audio";

/** How many attachments of each kind a request carries. */
export type MediaCounts = Readonly<Record<MediaKind, number>>;

export interface MediaTag {
  kind: MediaKind;
  /** 1-based place among the attachments of the kind. */
  index: number;
}

/** The handles of a prompt, split into the element handles and the media tags that name an attachment. */
export interface PromptHandles {
  elements: string[];
  media: string[];
}

/** An attachment as the composer holds it: its kind and how it reaches the server. */
export interface MediaItem {
  id: string;
  kind: MediaKind;
  /** A generation: the server receives its id. */
  genId?: string;
  /** An upload: the server receives the file. */
  videoFile?: unknown;
}

const NO_LIMIT: MediaCounts = {
  image: Number.POSITIVE_INFINITY,
  video: Number.POSITIVE_INFINITY,
  audio: Number.POSITIVE_INFINITY,
};
const MEDIA_HANDLE = /^(image|video|audio)([1-9]\d*)$/;
/** A tag in running text: not glued to a word before it, not followed by a handle character. */
const TAG_TOKEN = "(?<!\\w)@(image|video|audio)([1-9]\\d*)(?![A-Za-z0-9_-])";

/** The media tag a handle names (`image2`), or null for any other handle (`image0`, `image1a`, `bob`). */
export function parseMediaHandle(handle: string): MediaTag | null {
  const match = MEDIA_HANDLE.exec(handle);
  if (!match) return null;
  return { kind: match[1] as MediaKind, index: Number(match[2]) };
}

/** The handle of an attachment's tag: `image1`, written after the `@`. */
export function mediaHandle(kind: MediaKind, index: number): string {
  return `${kind}${index}`;
}

/** The handles that may be media tags: a media name whose number is within the attachments of its kind. */
export function mediaCandidates(handles: readonly string[], counts: MediaCounts): string[] {
  return handles.filter((handle) => {
    const tag = parseMediaHandle(handle);
    return tag !== null && tag.index <= counts[tag.kind];
  });
}

/**
 * Splits the handles of a prompt. A candidate is a media tag unless the user owns an element with
 * that handle (`owned`): a real element takes the name.
 */
export function classifyHandles(
  handles: readonly string[],
  counts: MediaCounts,
  owned: ReadonlySet<string>,
): PromptHandles {
  const media = mediaCandidates(handles, counts).filter((handle) => !owned.has(handle));
  const mediaSet = new Set(media);
  return {
    elements: handles.filter((handle) => !mediaSet.has(handle)),
    media,
  };
}

/**
 * The tag of each attachment, in the order the server numbers them: images in attachment order,
 * then videos (the generated ones first, then the uploaded ones, as the request lists them), then
 * audio in attachment order. An attachment past its limit, or one that reaches the server in no
 * way, gets no tag. `limits` omits the cut when left out.
 */
export function mediaTagNumbering(
  items: readonly MediaItem[],
  limits: MediaCounts = NO_LIMIT,
): Map<string, string> {
  const tags = new Map<string, string>();
  const images = items.filter((item) => item.kind === "image").slice(0, limits.image);
  const videos = items.filter((item) => item.kind === "video").slice(0, limits.video);
  const audio = items.filter((item) => item.kind === "audio").slice(0, limits.audio);
  const sentVideos = [
    ...videos.filter((item) => item.genId),
    ...videos.filter((item) => !item.genId && item.videoFile),
  ];

  images.forEach((item, index) => tags.set(item.id, mediaHandle("image", index + 1)));
  sentVideos.forEach((item, index) => tags.set(item.id, mediaHandle("video", index + 1)));
  audio.forEach((item, index) => tags.set(item.id, mediaHandle("audio", index + 1)));
  return tags;
}

/**
 * Renumbers the tags of a prompt after the attachments changed. `before` and `after` map an
 * attachment id to its tag. A tag follows its attachment to the new place; the tag of an attachment
 * that left is deleted, with the space after it. A tag that names an element (`isElement`), or a
 * number no attachment holds, stays as it is.
 */
export function remapMediaTags(
  text: string,
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
  isElement: (handle: string) => boolean,
): string {
  const moved = new Map<string, string | null>();
  for (const [id, handle] of before) {
    const next = after.get(id) ?? null;
    if (next !== handle) moved.set(handle, next);
  }
  if (moved.size === 0) return text;

  return text.replace(
    new RegExp(`${TAG_TOKEN}( ?)`, "g"),
    (match: string, kind: string, digits: string, space: string) => {
      const handle = `${kind}${digits}`;
      if (!moved.has(handle) || isElement(handle)) return match;
      const next = moved.get(handle);
      return next ? `@${next}${space}` : "";
    },
  );
}

/**
 * Replaces the media tags named in `media` with `label(tag)`; every other tag and all other text
 * stay as they are. The server calls it with the tags it resolved for this request.
 */
export function translateMediaTags(
  text: string,
  media: ReadonlySet<string>,
  label: (tag: MediaTag) => string,
): string {
  return text.replace(new RegExp(TAG_TOKEN, "g"), (match: string, kind: string, digits: string) => {
    if (!media.has(`${kind}${digits}`)) return match;
    return label({ kind: kind as MediaKind, index: Number(digits) });
  });
}
