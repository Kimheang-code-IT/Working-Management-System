import { describe, expect, it } from "vitest"

import { resolveRedirect, routeAfterLogin, safeNextPath } from "@/lib/auth-routing"

describe("safeNextPath", () => {
  it.each([
    "https://evil.test",
    "//evil.test",
    "/\\evil.test",
    "/\t/evil.test",
    "/.//evil.test",
    "javascript:alert(1)",
    "",
    null,
  ])("rejects %j", (next) => {
    expect(safeNextPath(next)).toBeNull()
  })

  it("keeps same-site paths with their query", () => {
    expect(safeNextPath("/documents?folder=f1")).toBe("/documents?folder=f1")
  })
})

describe("routeAfterLogin", () => {
  it("opens the dashboard unless there is a page to return to", () => {
    expect(routeAfterLogin()).toBe("/dashboard")
    expect(routeAfterLogin("/login")).toBe("/dashboard")
    expect(routeAfterLogin("//evil.test")).toBe("/dashboard")
    expect(routeAfterLogin("/projects/p1?task=t1")).toBe("/projects/p1?task=t1")
  })
})

describe("resolveRedirect", () => {
  it("sends signed-out visitors to login with a return path", () => {
    expect(resolveRedirect("/", "", false)).toBe("/login")
    expect(resolveRedirect("/documents", "?folder=f1", false)).toBe("/login?next=%2Fdocuments%3Ffolder%3Df1")
  })

  it("leaves the auth pages open to signed-out visitors", () => {
    for (const path of ["/login", "/forgot-password"]) expect(resolveRedirect(path, "", false)).toBeNull()
  })

  it("moves signed-in visitors off the login page and lets the rest through", () => {
    expect(resolveRedirect("/login", "", true)).toBe("/dashboard")
    expect(resolveRedirect("/login", "?next=%2Ftasks", true)).toBe("/tasks")
    expect(resolveRedirect("/", "", true)).toBe("/dashboard")
    expect(resolveRedirect("/dashboard", "", true)).toBeNull()
  })

  it("forwards addresses of the previous product", () => {
    expect(resolveRedirect("/members", "", true)).toBe("/users")
    expect(resolveRedirect("/signup", "", false)).toBe("/login")
  })
})
