import { NextResponse, type NextRequest } from "next/server"

import { SESSION_HINT_COOKIE, resolveRedirect } from "@/lib/auth-routing"

/**
 * Next.js Proxy (formerly middleware): sends visitors to the right page before
 * anything renders. Routing only, NOT access control; see lib/auth-routing.ts.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  const target = resolveRedirect(pathname, search, request.cookies.get(SESSION_HINT_COOKIE)?.value === "1")
  return target ? NextResponse.redirect(new URL(target, request.url)) : NextResponse.next()
}

export const config = {
  // Pages only.
  matcher: ["/((?!api/|_next/|.*\\..*).*)"],
}
