import { ROUTES } from "@/lib/config/env"

/**
 * Where a visitor belongs. Shared by proxy.ts (server redirects) and the client guards, so both always agree.
 *
 * The cookie is only a routing HINT written by the browser: it holds no identity or token and anyone can edit it. It
 * must never grant access. The layout re-checks the real session, and the API authorizes every request.
 */

export const SESSION_HINT_COOKIE = "wms_signed_in"
const HINT_MAX_AGE = 60 * 60 * 24 * 30

/** Keeps the hint in step with the session. */
export function writeSessionHint(signedIn: boolean): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : ""
  document.cookie = `${SESSION_HINT_COOKIE}=${signedIn ? "1" : ""}; Path=/; Max-Age=${signedIn ? HINT_MAX_AGE : 0}; SameSite=Lax${secure}`
}

/** `next` as a same-site path, or null (blocks open redirects such as "//host"). */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next?.startsWith("/")) return null
  try {
    // Parse like the browser does: it drops tabs/newlines and reads "\" as "/".
    const base = "http://same-site.invalid"
    const url = new URL(next, base)
    if (url.origin !== base || url.pathname.startsWith("//")) return null
    return url.pathname + url.search + url.hash
  } catch {
    return null
  }
}

/** Landing page after sign-in: `next`, else the dashboard. */
export function routeAfterLogin(next?: string | null): string {
  const target = safeNextPath(next)
  const pathname = target?.split(/[?#]/)[0]
  return !target || pathname === ROUTES.root || pathname === ROUTES.login ? ROUTES.dashboard : target
}

/** Pages of the previous product that people may have bookmarked. */
const MOVED: Record<string, string> = { "/members": ROUTES.users, "/audit": `${ROUTES.settings}?tab=audit`, "/signup": ROUTES.login }

/** Redirect target for a page request, or null to let it through. */
export function resolveRedirect(pathname: string, search: string, signedIn: boolean): string | null {
  if (MOVED[pathname]) return MOVED[pathname]
  if (pathname === ROUTES.login) return signedIn ? routeAfterLogin(new URLSearchParams(search).get("next")) : null
  if (pathname === ROUTES.forgotPassword || pathname === ROUTES.stationScreen) return null
  if (pathname === ROUTES.root) return signedIn ? ROUTES.dashboard : ROUTES.login
  return signedIn ? null : `${ROUTES.login}?next=${encodeURIComponent(pathname + search)}`
}
