import { describe, expect, it } from "vitest"

import {
  parseSessionRole,
  resolveRedirect,
  routeAfterLogin,
  safeNextPath,
  sessionRoleOf,
} from "@/lib/auth-routing"

describe("session role", () => {
  it("treats only active platform admins as platform", () => {
    expect(sessionRoleOf({ platformRole: "super_admin" })).toBe("platform")
    expect(sessionRoleOf({ platformRole: "admin" })).toBe("platform")
    expect(sessionRoleOf({ platformRole: "admin", disabled: true })).toBe("workspace")
    expect(sessionRoleOf({ platformRole: null })).toBe("workspace")
  })

  it("ignores unknown cookie values", () => {
    expect(parseSessionRole("platform")).toBe("platform")
    expect(parseSessionRole("root")).toBeNull()
    expect(parseSessionRole("")).toBeNull()
    expect(parseSessionRole(undefined)).toBeNull()
  })
})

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
    expect(safeNextPath("/documents?folderId=f1")).toBe("/documents?folderId=f1")
  })
})

describe("routeAfterLogin", () => {
  it("falls back to the role's home", () => {
    expect(routeAfterLogin("platform")).toBe("/admin")
    expect(routeAfterLogin("workspace")).toBe("/dashboard")
    expect(routeAfterLogin("workspace", "/login")).toBe("/dashboard")
  })

  it("honours next only where the role may go", () => {
    expect(routeAfterLogin("workspace", "/billing")).toBe("/billing")
    expect(routeAfterLogin("platform", "/admin/users")).toBe("/admin/users")
    expect(routeAfterLogin("workspace", "/admin/users")).toBe("/dashboard")
    expect(routeAfterLogin("workspace", "/x/../admin")).toBe("/dashboard")
  })
})

describe("resolveRedirect", () => {
  it("sends signed-out visitors to login with a return path", () => {
    expect(resolveRedirect("/", "", null)).toBe("/login")
    expect(resolveRedirect("/documents", "?folderId=f1", null)).toBe("/login?next=%2Fdocuments%3FfolderId%3Df1")
    expect(resolveRedirect("/admin", "", null)).toBe("/login?next=%2Fadmin")
  })

  it("leaves the auth pages open to signed-out visitors", () => {
    for (const path of ["/login", "/signup", "/forgot-password"]) expect(resolveRedirect(path, "", null)).toBeNull()
  })

  it("moves signed-in visitors off the auth pages by role", () => {
    expect(resolveRedirect("/login", "", "platform")).toBe("/admin")
    expect(resolveRedirect("/signup", "", "workspace")).toBe("/dashboard")
    expect(resolveRedirect("/login", "?next=%2Frules", "workspace")).toBe("/rules")
    expect(resolveRedirect("/", "", "platform")).toBe("/admin")
  })

  it("lets signed-in requests through (the admin layout shows its own 403)", () => {
    expect(resolveRedirect("/dashboard", "", "workspace")).toBeNull()
    expect(resolveRedirect("/admin", "", "workspace")).toBeNull()
  })
})
