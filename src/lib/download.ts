/** File name of a download, from the generation id and the media kind. */
export function downloadName(id: string, kind: "image" | "video"): string {
  return `palette-studio-${id}.${kind === "video" ? "mp4" : "jpg"}`;
}
