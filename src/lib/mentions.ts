export interface MentionQuery {
  start: number;
  query: string;
}

const MENTION_BODY = /[A-Za-z0-9_-]*$/;
const WORD_CHAR = /\w/;

/**
 * Finds the token the caret is currently typing (`@` for elements, `/` for
 * skills), looking backwards from the caret. Both menus share the same shape.
 *
 * For `/` the token is refused when it is part of a URL (`://` or a path):
 * the previous character is another `/` or `:`, or the body itself holds a `/`.
 */
function findTokenQuery(
  text: string,
  caret: number,
  marker: "@" | "/",
): MentionQuery | null {
  if (caret < 0 || caret > text.length) return null;

  const before = text.slice(0, caret);
  const body = MENTION_BODY.exec(before)?.[0] ?? "";
  const start = caret - body.length - 1;
  if (start < 0) return null;
  if (text[start] !== marker) return null;

  const previous = start > 0 ? text[start - 1] : "";
  if (previous !== "" && WORD_CHAR.test(previous)) return null;

  if (marker === "/") {
    // A `/` inside a URL is not a skills trigger: `https://host/path`.
    if (previous === "/" || previous === ":") return null;
    if (body.includes("/")) return null;
  }

  return { start, query: body };
}

/**
 * Finds the `@mention` the caret is currently typing, looking backwards from
 * the caret. Returns null when the caret is not inside a mention.
 */
export function findMentionQuery(
  text: string,
  caret: number,
): MentionQuery | null {
  return findTokenQuery(text, caret, "@");
}

/**
 * Sibling of `findMentionQuery` for the `/skills` menu: a `/` at the start of a
 * word, with the same query shape and word-boundary rules.
 */
export function findSlashQuery(
  text: string,
  caret: number,
): MentionQuery | null {
  return findTokenQuery(text, caret, "/");
}

/**
 * Replaces the mention being typed with `@handle ` and returns the new text
 * with the caret right after the inserted space.
 */
export function applyMention(
  text: string,
  mention: MentionQuery,
  caret: number,
  handle: string,
): { text: string; caret: number } {
  const tail = /^[A-Za-z0-9_-]*/.exec(text.slice(caret))?.[0] ?? "";
  const end = Math.max(mention.start, Math.min(caret + tail.length, text.length));
  const next = `${text.slice(0, mention.start)}@${handle} ${text.slice(end)}`;
  return { text: next, caret: mention.start + handle.length + 2 };
}

/** Removes the `/query` being typed (nothing is inserted: a skill replaces the prompt). */
export function applySlash(
  text: string,
  slash: MentionQuery,
  caret: number,
): { text: string; caret: number } {
  const tail = /^[A-Za-z0-9_-]*/.exec(text.slice(caret))?.[0] ?? "";
  const end = Math.max(slash.start, Math.min(caret + tail.length, text.length));
  return { text: `${text.slice(0, slash.start)}${text.slice(end)}`, caret: slash.start };
}

/**
 * Filters the elements that can be cited by the typed mention: first the ones
 * whose handle starts with the query, then the ones whose name contains it.
 */
export function filterMentionCandidates<T extends { handle?: string; name: string }>(
  elements: T[],
  query: string,
  limit: number = 6,
): T[] {
  const needle = query.toLowerCase();
  const byHandle: T[] = [];
  const byName: T[] = [];

  for (const element of elements) {
    if (!element.handle) continue;
    const handle = element.handle.toLowerCase();
    // An empty query matches every handle, so no element reaches byName.
    if (handle.startsWith(needle)) {
      byHandle.push(element);
      continue;
    }
    if (element.name.toLowerCase().includes(needle)) {
      byName.push(element);
    }
  }

  return [...byHandle, ...byName].slice(0, limit);
}

function handlePattern(handle: string): RegExp {
  const escaped = handle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<!\\w)@${escaped}(?![A-Za-z0-9_-])`, "g");
}

/** Appends `@handle ` for each handle the prompt does not cite yet, keeping the existing text. */
export function addHandles(text: string, handles: readonly string[]): string {
  let next = text;
  for (const handle of handles) {
    if (handlePattern(handle).test(next)) continue;
    const needsSpace = next.length > 0 && !/\s$/.test(next);
    next = `${next}${needsSpace ? " " : ""}@${handle} `;
  }
  return next;
}

/** Removes every `@handle` (and one space after it) from the prompt. */
export function removeHandle(text: string, handle: string): string {
  return text.replace(new RegExp(`${handlePattern(handle).source} ?`, "g"), "");
}

export interface MentionSegment {
  text: string;
  mention: boolean;
}

/** Splits the prompt so the `@handle`s of known elements can be highlighted in place. */
export function splitMentions(
  text: string,
  known: (handle: string) => boolean,
): MentionSegment[] {
  const segments: MentionSegment[] = [];
  let end = 0;
  for (const match of text.matchAll(/(?<!\w)@([A-Za-z0-9_-]+)/g)) {
    if (!known(match[1])) continue;
    if (match.index > end) segments.push({ text: text.slice(end, match.index), mention: false });
    segments.push({ text: match[0], mention: true });
    end = match.index + match[0].length;
  }
  if (end < text.length) segments.push({ text: text.slice(end), mention: false });
  return segments;
}

/** Like `addHandles`, but writes at the caret, never in the middle of a word. */
export function insertHandles(
  text: string,
  handles: readonly string[],
  caret: number,
): { text: string; caret: number } {
  const missing = handles.filter((handle) => !handlePattern(handle).test(text));
  if (missing.length === 0) return { text, caret };

  const at = Math.max(0, Math.min(caret, text.length));
  const split = at + (/^\S*/.exec(text.slice(at))?.[0].length ?? 0);
  // A caret at the start of a word stays before it.
  const point = at === 0 || /\s/.test(text[at - 1]) ? at : split;
  const before = text.slice(0, point);
  const after = text.slice(point).replace(/^ /, "");
  const lead = before.length > 0 && !/\s$/.test(before) ? " " : "";
  const added = `${lead}${missing.map((handle) => `@${handle} `).join("")}`;
  return { text: `${before}${added}${after}`, caret: before.length + added.length };
}
