import { NextResponse } from "next/server";
import * as z from "zod";

import { requireUser } from "@/lib/dal";
import {
  bytesBody,
  isAllowedRunwareMediaUrl,
  signPaths,
} from "@/lib/generations";
import { readLimited } from "@/lib/media-storage";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/safe-log";
import { getMessages } from "@/i18n/server";
import { apiGenerationsMessages } from "@/i18n/messages/app-api-generations";

const NO_STORE = { "Cache-Control": "private, no-store" };
// The media never changes once stored, so the bytes can be large.
const MAX_BYTES = 200 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 60_000;

const COLUMNS =
  "id, user_id, type, image_path, image_url, video_path, video_url";

type Row = {
  id: string;
  user_id: string;
  type: "image" | "video";
  image_path: string | null;
  image_url: string | null;
  video_path: string | null;
  video_url: string | null;
};

/**
 * Streams the media of a generation as a file download.
 *
 * The browser ignores the `download` attribute on a cross-origin URL that
 * carries no `Content-Disposition: attachment`, so the app used to open the
 * media in a new tab. This route answers with the attachment header, serving
 * the stored object when there is one and falling back to the upstream media.
 */
export async function GET(
  _request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const t = await getMessages(apiGenerationsMessages);
  const user = await requireUser();
  if (!user) {
    return NextResponse.json({ error: t.notAuthenticated }, { status: 401, headers: NO_STORE });
  }

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) {
    return NextResponse.json({ error: t.invalidGeneration }, { status: 400, headers: NO_STORE });
  }

  const { data, error } = await createAdminClient()
    .from("generations")
    .select(COLUMNS)
    .eq("id", id)
    .eq("user_id", user.userId)
    .maybeSingle();
  if (error) {
    logError("download: load failed", error);
    return NextResponse.json({ error: t.downloadLoadFailed }, { status: 500, headers: NO_STORE });
  }

  const row = data as Row | null;
  if (!row) {
    return NextResponse.json({ error: t.notFound }, { status: 404, headers: NO_STORE });
  }

  const isVideo = row.type === "video";
  const path = isVideo ? row.video_path : row.image_path;
  const upstream = isVideo ? row.video_url : row.image_url;
  const extension = isVideo ? "mp4" : "jpg";
  const filename = `palette-studio-${row.id}.${extension}`;

  // The stored object is preferred: it is the owner's own copy and never expires.
  if (path) {
    const signed = await signPaths(user.userId, [path]);
    const url = signed.get(path);
    if (url) {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      if (response.ok) {
        const bytes = await readLimited(response, MAX_BYTES);
        if (bytes && bytes.byteLength > 0) {
          return new NextResponse(bytesBody(bytes), {
            headers: {
              "Content-Type": isVideo ? "video/mp4" : "application/octet-stream",
              "Content-Disposition": `attachment; filename="${filename}"`,
              "Content-Length": String(bytes.byteLength),
              "Cache-Control": "private, no-store",
            },
          });
        }
      }
    }
  }

  // Fall back to the upstream media when the object was never synced.
  if (upstream && isAllowedRunwareMediaUrl(upstream)) {
    const response = await fetch(upstream, {
      redirect: "error",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (response.ok) {
      const bytes = await readLimited(response, MAX_BYTES);
      if (bytes && bytes.byteLength > 0) {
        return new NextResponse(bytesBody(bytes), {
          headers: {
            "Content-Type": response.headers.get("content-type") ?? "application/octet-stream",
            "Content-Disposition": `attachment; filename="${filename}"`,
            "Content-Length": String(bytes.byteLength),
            "Cache-Control": "private, no-store",
          },
        });
      }
    }
  }

  return NextResponse.json(
    { error: t.fileNotReady },
    { status: 404, headers: NO_STORE },
  );
}
