import type { ReactNode } from "react"
import type { LucideIcon } from "lucide-react"
import {
  CalendarDays,
  ChartColumn,
  Folder,
  FolderKanban,
  House,
  Settings,
  ShieldCheck,
  UsersRound,
} from "lucide-react"
import type { Session } from "@/lib/api/types"
import { ROUTES } from "@/lib/config/env"

/**
 * One typed tree drives the sidebar, the command palette and the header breadcrumbs. Titles are English fallbacks for
 * the `nav.<id>` messages.
 */

/** A leaf link: a top-level item or a child inside a group. */
export type NavLink = {
  id: string
  title: string
  url: string
  /** Permission needed to see it. Modules that are off take their permissions with them. */
  permission?: string
}

export type SidebarNavItem =
  | ({ kind: "link"; icon: ReactNode } & NavLink)
  | { kind: "group"; id: string; title: string; icon: ReactNode; items: NavLink[] }
  | { kind: "action"; id: string; title: string; icon: ReactNode; /** Opens the settings dialog. */ action: "settings" }

export type NavSection = {
  id: string
  /** "end" sections are pushed to the bottom of the sidebar. */
  placement?: "start" | "end"
  items: SidebarNavItem[]
}

const icon = (Icon: LucideIcon) => <Icon className="size-4" />

export const NAV_SECTIONS: NavSection[] = [
  {
    id: "main",
    items: [
      { kind: "link", id: "dashboard", title: "Dashboard", url: ROUTES.dashboard, icon: icon(House) },
      {
        kind: "group", id: "projects", title: "Projects", icon: icon(FolderKanban),
        items: [
          { id: "projects-all", title: "All Projects", url: ROUTES.projects, permission: "projects.view" },
          { id: "projects-tasks", title: "My Tasks", url: ROUTES.tasks, permission: "tasks.view" },
        ],
      },
      {
        kind: "group", id: "employees", title: "Employees", icon: icon(UsersRound),
        items: [
          { id: "employees-list", title: "Employee List", url: ROUTES.employees, permission: "employees.view" },
          { id: "employees-departments", title: "Departments", url: ROUTES.departments, permission: "employees.view" },
          { id: "employees-attendance", title: "Attendance", url: ROUTES.attendance, permission: "attendance.view" },
          { id: "employees-requests", title: "Leave & Permission", url: ROUTES.requests, permission: "requests.view" },
        ],
      },
      { kind: "link", id: "documents", title: "Documents", url: ROUTES.documents, icon: icon(Folder), permission: "documents.view" },
      { kind: "link", id: "meetings", title: "Meetings", url: ROUTES.meetings, icon: icon(CalendarDays), permission: "meetings.view" },
      { kind: "link", id: "reports", title: "Reports", url: ROUTES.reports, icon: icon(ChartColumn), permission: "reports.view" },
      { kind: "link", id: "users", title: "Users & Roles", url: ROUTES.users, icon: icon(ShieldCheck), permission: "users.view" },
    ],
  },
  {
    id: "system",
    placement: "end",
    items: [
      { kind: "action", id: "settings", title: "Settings", icon: icon(Settings), action: "settings" },
    ],
  },
]

/** What this person can open. */
export function visibleNavSections(session: Pick<Session, "permissions"> | null): NavSection[] {
  const allowed = (link: NavLink) => !link.permission || !!session?.permissions[link.permission]
  return NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.flatMap((item): SidebarNavItem[] => {
      if (item.kind === "action") return [item]
      if (item.kind === "link") return allowed(item) ? [item] : []
      const items = item.items.filter(allowed)
      return items.length ? [{ ...item, items }] : []
    }),
  }))
}

/** True when `pathname` is this link's page or one below it. */
export function isNavItemActive(item: NavLink, pathname: string): boolean {
  return pathname === item.url || pathname.startsWith(`${item.url}/`)
}

/** Every navigable link with the title of the group it sits in (if any). */
export type FlatNavLink = NavLink & { parent?: { id: string; title: string }; icon?: ReactNode }

export function flattenNav(sections: NavSection[] = NAV_SECTIONS): FlatNavLink[] {
  return sections.flatMap((section) =>
    section.items.flatMap((item): FlatNavLink[] => {
      if (item.kind === "link") return [item]
      if (item.kind === "group") return item.items.map((child) => ({ ...child, icon: item.icon, parent: { id: item.id, title: item.title } }))
      return []
    })
  )
}

export type BreadcrumbSegment = {
  /** Message id (`nav.<id>`) when the label can be translated. */
  id?: string
  label: string
  href?: string
}

/** Header breadcrumbs: the page's place in the navigation, then the open record. */
export function buildBreadcrumbs(pathname: string, trail: { label: string; href?: string }[] = []): BreadcrumbSegment[] {
  const link = flattenNav().find((item) => isNavItemActive(item, pathname))
  if (!link) return trail
  return [
    ...(link.parent ? [{ id: link.parent.id, label: link.parent.title }] : []),
    { id: link.id, label: link.title, href: link.url },
    ...trail,
  ]
}
