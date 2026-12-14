/** Images the user attaches to a prompt (upload or paste), sent as data URLs. */
export const MAX_ATTACHMENTS = 8;
// Base64 characters across all attachments; keeps the request under the 10 MB body limit.
export const MAX_ATTACHMENT_CHARS = 9_000_000;

export const ATTACHMENT_PATTERN = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/;

export function isImageType(type: string): boolean {
  return type.startsWith("image/");
}

/** True when the list is within the count and total size limits and each entry is an image data URL. */
export function validAttachments(list: readonly string[]): boolean {
  if (list.length > MAX_ATTACHMENTS) return false;
  let total = 0;
  for (const item of list) {
    total += item.length;
    if (total > MAX_ATTACHMENT_CHARS || !ATTACHMENT_PATTERN.test(item)) return false;
  }
  return true;
}
