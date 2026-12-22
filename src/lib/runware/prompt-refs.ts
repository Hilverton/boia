import type { MediaTag } from "../media-tags.ts";

export type PromptConvention = "natural" | "atImage" | "imageSpace" | "angle";

export type ElementKind = "personagem" | "local" | "adereco";

export interface ElementRef {
  handle: string;
  kind: ElementKind;
  imageCount: number;
  firstIndex: number;
}

const KIND_LABELS: Record<ElementKind, string> = {
  personagem: "character",
  local: "location",
  adereco: "object",
};

const HANDLE_PATTERN = /(?<![\w])@([A-Za-z0-9_-]+)/g;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Detects how a model expects image references to be written in the prompt,
 * based on the `positivePrompt` description published in its schema.
 */
export function detectConvention(
  description: string | null | undefined,
): PromptConvention {
  if (!description) return "natural";
  if (description.includes("<<<image_1>>>")) return "angle";
  if (description.includes("@Image1")) return "atImage";
  if (description.includes("`Image 1`")) return "imageSpace";
  return "natural";
}

/**
 * Lists the distinct handles referenced by a prompt, in order of first
 * appearance. A handle is `@` followed by `[A-Za-z0-9_-]+` that is not glued
 * to a word character before it, so e-mail addresses do not match.
 */
export function extractHandles(prompt: string): string[] {
  const handles: string[] = [];
  const seen = new Set<string>();
  for (const match of prompt.matchAll(HANDLE_PATTERN)) {
    const handle = match[1];
    if (seen.has(handle)) continue;
    seen.add(handle);
    handles.push(handle);
  }
  return handles;
}

/** The label an image takes in the body of the prompt, in the model's convention (`index` is 1-based). */
export function bodyLabel(convention: PromptConvention, index: number): string {
  switch (convention) {
    case "atImage":
      return `@Image${index}`;
    case "imageSpace":
      return `Image ${index}`;
    case "angle":
      return `<<<image_${index}>>>`;
    case "natural":
      return `reference image ${index}`;
  }
}

function captionLabel(convention: PromptConvention, index: number): string {
  switch (convention) {
    case "atImage":
      return `@Image${index}`;
    case "imageSpace":
      return `Image ${index}`;
    case "angle":
      return `<<<image_${index}>>>`;
    case "natural":
      return `image ${index}`;
  }
}

function elementIndices(element: ElementRef): number[] {
  const indices: number[] = [];
  for (let offset = 0; offset < element.imageCount; offset += 1) {
    indices.push(element.firstIndex + offset);
  }
  return indices;
}

function replaceHandle(
  prompt: string,
  handle: string,
  replacement: string,
): string {
  const pattern = new RegExp(
    `(?<!\\w)@${escapeRegExp(handle)}(?![A-Za-z0-9_-])`,
    "g",
  );
  return prompt.replace(pattern, replacement);
}

/**
 * Rewrites a user prompt so image references follow the model's convention,
 * replacing each `@handle` with the handle plus its reference labels.
 */
export function rewritePrompt(input: {
  prompt: string;
  convention: PromptConvention;
  elements: ElementRef[];
}): string {
  const { prompt, convention, elements } = input;
  if (elements.length === 0) return prompt;

  const natural = convention === "natural";
  let body = prompt;

  for (const element of elements) {
    const indices = elementIndices(element);
    if (indices.length === 0) continue;
    const bodyLabels = indices.map((index) => bodyLabel(convention, index));
    const list = natural
      ? bodyLabels.join(" and ")
      : bodyLabels.join(", ");
    body = replaceHandle(body, element.handle, `${element.handle} (${list})`);
  }

  if (!natural) return body;

  const captions = elements.map((element) => {
    const indices = elementIndices(element);
    const labels = indices.map((index) => captionLabel(convention, index));
    return `${labels.join(" and ")} = ${element.handle} (${KIND_LABELS[element.kind]})`;
  });

  return `Reference images: ${captions.join(" ; ")}.\n\n${body}`;
}

/**
 * What a media tag (`@image2`, `@video1`, `@audio1`) becomes in the body of the prompt. An image takes
 * the label of the model's convention, numbered after the element images (`imageOffset` of them); a
 * video and an audio take the words of their sentences ("Video 1", "Audio 1").
 */
export function mediaBodyLabel(
  tag: MediaTag,
  convention: PromptConvention,
  imageOffset: number,
): string {
  if (tag.kind === "image") return bodyLabel(convention, imageOffset + tag.index);
  if (tag.kind === "video") return `Video ${tag.index}`;
  return `Audio ${tag.index}`;
}

/**
 * Sentence appended to the prompt for the videos the user attached directly as
 * references. They are numbered separately from the images.
 */
export function describeVideoAttachments(count: number): string {
  if (count <= 0) return "";
  const labels: string[] = [];
  for (let index = 1; index <= count; index += 1) {
    labels.push(`Video ${index}`);
  }
  return `\n\nReference videos: ${labels.join(" and ")}.`;
}

/**
 * Sentence appended to the prompt for the audio the user attached as references. It is numbered
 * on its own and carries no `@` label: `@audio1` would be read as an element handle.
 */
export function describeAudioAttachments(count: number): string {
  if (count <= 0) return "";
  const labels: string[] = [];
  for (let index = 1; index <= count; index += 1) {
    labels.push(`Audio ${index}`);
  }
  return `\n\nReference audio: ${labels.join(" and ")}.`;
}

/**
 * Sentence appended to the prompt for images the user attached directly (not
 * through an element). They come after the element images in the reference list.
 */
export function describeAttachments(
  convention: PromptConvention,
  firstIndex: number,
  count: number,
): string {
  if (count <= 0) return "";
  const labels: string[] = [];
  for (let offset = 0; offset < count; offset += 1) {
    labels.push(captionLabel(convention, firstIndex + offset));
  }
  return `\n\nAdditional reference images: ${labels.join(" and ")}.`;
}
