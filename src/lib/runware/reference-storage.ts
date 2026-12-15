import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { parseDataUrl, type ParsedDataUrl } from "@/lib/elements";

export const REFERENCE_URL_TTL_S = 3600;

/**
 * Uploads the images the user attached to a prompt into the private
 * `generations` bucket, under `<userId>/references/`. The generation row keeps
 * the paths; the panel signs them on read, so the signed URLs never expire in
 * the database.
 */
export async function uploadReferenceAttachments(
  userId: string,
  dataUrls: string[],
): Promise<string[]> {
  if (dataUrls.length === 0) return [];

  const parsed: ParsedDataUrl[] = [];
  for (const dataUrl of dataUrls) {
    const image = parseDataUrl(dataUrl);
    // An attachment the client sent is already validated by the route schema;
    // a rejected one is skipped rather than failing the whole generation.
    if (image) parsed.push(image);
  }
  if (parsed.length === 0) return [];

  const storage = createAdminClient().storage.from("generations");
  const uploaded: string[] = [];
  try {
    for (const image of parsed) {
      const path = `${userId}/references/${crypto.randomUUID()}.${image.ext}`;
      const { error } = await storage.upload(path, image.bytes, {
        contentType: image.mime,
        upsert: false,
      });
      if (error) throw error;
      uploaded.push(path);
    }
    return uploaded;
  } catch (error) {
    if (uploaded.length > 0) {
      const { error: removeError } = await storage.remove(uploaded);
      if (removeError) {
        console.error("references: upload rollback failed", removeError.message);
      }
    }
    throw error;
  }
}

/** Removes the stored reference objects of a generation that will not exist. */
export async function removeReferenceObjects(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const { error } = await createAdminClient().storage.from("generations").remove(paths);
  if (error) console.error("references: storage removal failed", error.message);
}
