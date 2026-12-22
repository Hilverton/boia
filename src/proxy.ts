import { NextResponse, type NextRequest } from "next/server";

import { updateSession } from "@/lib/supabase/proxy";

// Paths a signed-out visitor may open. /.well-known serves OAuth metadata (RFC 9728).
const PUBLIC_PATHS = ["/login", "/signup", "/auth", "/.well-known"];
// Signed-in users have no reason to see these.
const GUEST_ONLY_PATHS = ["/login", "/signup"];
// Signed-out visitors are sent to login and brought back here afterwards.
const CONSENT_PATH = "/oauth/consent";

function matches(pathname: string, path: string) {
  return pathname === path || pathname.startsWith(`${path}/`);
}

function redirectTo(
  request: NextRequest,
  pathname: string,
  from: NextResponse,
  search = "",
) {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = search;
  const response = NextResponse.redirect(url);
  // Carry over any session cookies refreshed by updateSession, plus the
  // no-store headers @supabase/ssr attaches to them.
  from.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
  for (const key of ["cache-control", "expires", "pragma"]) {
    const value = from.headers.get(key);
    if (value) response.headers.set(key, value);
  }
  return response;
}

export async function proxy(request: NextRequest) {
  const { response, user } = await updateSession(request);
  const { pathname } = request.nextUrl;

  // API routes only get the session refresh. Each handler answers 401 itself
  // (requireUser) so fetch() callers never receive a redirect to an HTML page.
  if (pathname.startsWith("/api/")) return response;

  // Server Action POSTs: a 307 would replay the POST on another route, where
  // the action does not exist. Actions authorize themselves (login/signup are
  // public, logout only ends the caller's own session, others call verifySession).
  if (request.headers.has("next-action")) return response;

  const isPublic = PUBLIC_PATHS.some((path) => matches(pathname, path));

  if (!user && !isPublic) {
    if (matches(pathname, CONSENT_PATH)) {
      const next = encodeURIComponent(`${pathname}${request.nextUrl.search}`);
      return redirectTo(request, "/login", response, `?next=${next}`);
    }
    return redirectTo(request, "/login", response);
  }

  if (user && GUEST_ONLY_PATHS.some((path) => matches(pathname, path))) {
    return redirectTo(request, "/", response);
  }

  return response;
}

export const config = {
  matcher: [
    // api/mcp/upload stays out: the proxy buffers at most 10 MB of a body and silently
    // truncates the rest, and that route takes 25 MB with its own ticket instead of a session.
    // Everything else except Next internals and static assets. /api is included on
    // purpose: the proxy must refresh the Supabase session cookies there too.
    "/((?!_next/static|_next/image|favicon.ico|api/mcp/upload(?:/|$)|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
