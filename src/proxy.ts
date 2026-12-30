import { NextResponse, type NextRequest } from "next/server";

import { redirectFor, validNextPath } from "@/lib/auth-routes";
import { safeNextPath } from "@/lib/safe-next";
import { updateSession } from "@/lib/supabase/proxy";

function redirectTo(
  request: NextRequest,
  pathname: string,
  from: NextResponse,
  next: string | null = null,
) {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = "";
  // Only a valid project path or the OAuth consent screen travels as `next`;
  // every other query string is dropped.
  if (next) url.searchParams.set("next", next);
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

  // Public paths (/, /app/login, /app/signup, /auth/*, /.well-known/*) and guest-only
  // paths are decided in lib/auth-routes.
  const target = redirectFor(pathname, Boolean(user));
  if (target) {
    // A visitor who asked for a project or the OAuth consent screen comes back
    // to it after logging in.
    const next =
      target === "/app/login"
        ? (safeNextPath(`${pathname}${request.nextUrl.search}`) ?? validNextPath(pathname))
        : null;
    return redirectTo(request, target, response, next);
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
