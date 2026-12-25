const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROJECT_PATH = /^\/app\/projetos\/([^/]+)\/?$/;

export function isProjectId(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function projectPath(id: string | null): string {
  return id ? `/app/projetos/${id}` : "/app";
}

/** Project id in a `/app/projetos/<id>` pathname, or null for any other path. */
export function projectIdFromPath(pathname: string): string | null {
  const match = PROJECT_PATH.exec(pathname);
  return match && isProjectId(match[1]) ? match[1] : null;
}

export type AppTab =
  | "home"
  | "studio"
  | "gallery"
  | "elements"
  | "skills"
  | "favorites"
  | "help";

const TAB_PATHS: Record<Exclude<AppTab, "studio">, string> = {
  home: "/app",
  gallery: "/app/galeria",
  elements: "/app/elementos",
  skills: "/app/skills",
  favorites: "/app/favoritos",
  help: "/app/ajuda",
};

/** Tab shown for a pathname; the studio covers `/app/projetos/<id>`. */
export function tabFromPath(pathname: string): AppTab {
  const clean = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
  const hit = (Object.keys(TAB_PATHS) as Array<keyof typeof TAB_PATHS>).find(
    (tab) => TAB_PATHS[tab] === clean,
  );
  if (hit) return hit;
  // A project page is the studio; anything else is the home page.
  return PROJECT_PATH.test(clean) ? "studio" : "home";
}

/**
 * URL of a tab. The studio has no URL of its own: it is a project page, so it
 * goes to the app home and the caller replaces it with the project path.
 */
export function tabPath(tab: AppTab): string {
  return tab === "studio" ? "/app" : TAB_PATHS[tab];
}
