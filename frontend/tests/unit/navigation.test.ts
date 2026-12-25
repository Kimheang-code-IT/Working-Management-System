import { describe, expect, it } from "vitest"

import { hasMessage } from "@/lib/i18n"
import { ADMIN_PERMISSIONS, EMPLOYEE_PERMISSIONS } from "@/lib/mock/permissions"
import { NAV_SECTIONS, buildBreadcrumbs, flattenNav, visibleNavSections } from "@/lib/navigation"

const titles = (permissions: typeof ADMIN_PERMISSIONS) => flattenNav(visibleNavSections({ permissions })).map((link) => link.title)

describe("navigation", () => {
  it("shows an administrator every page", () => {
    expect(titles(ADMIN_PERMISSIONS)).toEqual(flattenNav().map((link) => link.title))
  })

  it("hides administration from employees", () => {
    const seen = titles(EMPLOYEE_PERMISSIONS)
    expect(seen).toContain("My Tasks")
    for (const hidden of ["Users & Roles", "Reports", "Settings"]) expect(seen).not.toContain(hidden)
  })

  it("drops a group whose module is off", () => {
    const { "projects.view": _p, "tasks.view": _t, ...rest } = ADMIN_PERMISSIONS
    expect(visibleNavSections({ permissions: rest }).flatMap((s) => s.items).some((item) => item.id === "projects")).toBe(false)
  })

  it("has a message for every entry", () => {
    for (const item of NAV_SECTIONS.flatMap((s) => s.items)) {
      expect(hasMessage(`nav.${item.id}`), item.id).toBe(true)
      if (item.kind === "group") for (const child of item.items) expect(hasMessage(`nav.${child.id}`), child.id).toBe(true)
    }
  })

  it("builds breadcrumbs from the group, the page and the open record", () => {
    expect(buildBreadcrumbs("/projects/p1", [{ label: "Website" }]).map((s) => s.label)).toEqual(["Projects", "All Projects", "Website"])
    expect(buildBreadcrumbs("/nowhere")).toEqual([])
  })
})
