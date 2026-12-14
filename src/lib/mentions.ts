export interface MentionQuery {
  start: number;
  query: string;
}

const MENTION_BODY = /[A-Za-z0-9_-]*$/;
const WORD_CHAR = /\w/;

/**
 * Finds the `@mention` the caret is currently typing, looking backwards from
 * the caret. Returns null when the caret is not inside a mention.
 */
export function findMentionQuery(
  text: string,
  caret: number,
): MentionQuery | null {
  if (caret < 0 || caret > text.length) return null;

  const before = text.slice(0, caret);
  const body = MENTION_BODY.exec(before)?.[0] ?? "";
  const start = caret - body.length - 1;
  if (start < 0) return null;
  if (text[start] !== "@") return null;

  const previous = start > 0 ? text[start - 1] : "";
  if (previous !== "" && WORD_CHAR.test(previous)) return null;

  return { start, query: body };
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
