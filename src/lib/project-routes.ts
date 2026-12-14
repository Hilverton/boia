const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROJECT_PATH = /^\/projetos\/([^/]+)\/?$/;

export function isProjectId(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function projectPath(id: string | null): string {
  return id ? `/projetos/${id}` : "/";
}

/** Project id in a `/projetos/<id>` pathname, or null for any other path. */
export function projectIdFromPath(pathname: string): string | null {
  const match = PROJECT_PATH.exec(pathname);
  return match && isProjectId(match[1]) ? match[1] : null;
}

export type AppTab = "studio" | "gallery" | "elements" | "favorites" | "help";

const TAB_PATHS: Record<Exclude<AppTab, "studio">, string> = {
  gallery: "/galeria",
  elements: "/elementos",
  favorites: "/favoritos",
  help: "/ajuda",
};

/** Tab shown for a pathname; the studio covers `/` and `/projetos/<id>`. */
export function tabFromPath(pathname: string): AppTab {
  const clean = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
  const hit = (Object.keys(TAB_PATHS) as Array<keyof typeof TAB_PATHS>).find(
    (tab) => TAB_PATHS[tab] === clean,
  );
  return hit ?? "studio";
}

/** URL of a tab; the studio goes back to the root. */
export function tabPath(tab: AppTab): string {
  return tab === "studio" ? "/" : TAB_PATHS[tab];
}
