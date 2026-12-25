import type { ReactNode } from "react"
import type { LucideIcon } from "lucide-react"
import {
  BadgeCheck,
  ChartColumn,
  CircleHelp,
  CodeXml,
  Folder,
  House,
  Logs,
  Scan,
  Settings,
  ShieldCheck,
  ReceiptText,
  ShieldUser,
  UsersRound,
} from "lucide-react"
import { ROUTES } from "@/lib/config/env"
import { homeRouteForRole, sessionRoleOf } from "@/lib/auth-routing"
import { isPlatformAdmin } from "@/lib/permissions"
import type { User, UserRole } from "@/lib/types"

/**
 * Centralized, typed navigation + route metadata (spec §3/§11).
 *
 * One tree drives the sidebar, the command palette and the header
 * breadcrumbs, so components never keep their own nav arrays or titles.
 * Approved placements (DECISIONS.md): History under OCR, Audit under Logs,
 * Admin only for owners. Quotations and Members are not in the navigation;
 * their routes still exist and keep working.
 */

/** A leaf link: a top-level item or a child inside a group. */
export type NavLink = {
  id: string
  title: string
  url: string
  /** Prefix matching for active highlighting on nested routes. */
  activePrefix?: string
}

export type SidebarNavItem =
  | ({ kind: "link"; icon: ReactNode } & NavLink)
  | {
      kind: "group"
      id: string
      title: string
      icon: ReactNode
      items: NavLink[]
    }
  | {
      kind: "action"
      id: string
      title: string
      icon: ReactNode
      /** Handled by the sidebar component (Settings dialog). */
      action: "settings"
    }

export type NavSection = {
  id: string
  /** Optional group label; the main section has none. */
  label?: string
  /** "end" sections are pushed to the bottom of the sidebar. */
  placement?: "start" | "end"
  /** Hidden unless the session user has one of these roles. */
  roles?: UserRole[]
  /** Hidden unless the user is a platform administrator. */
  platformOnly?: boolean
  items: SidebarNavItem[]
}

const icon = (Icon: LucideIcon) => <Icon className="size-4" />

export const NAV_SECTIONS: NavSection[] = [
  {
    id: "main",
    items: [
      {
        kind: "link",
        id: "home",
        title: "Home",
        url: ROUTES.dashboard,
        icon: icon(House),
      },
      {
        kind: "link",
        id: "ocr",
        title: "OCR",
        url: ROUTES.ocr,
        icon: icon(Scan),
      },
      {
        kind: "link",
        id: "documents",
        title: "Documents",
        url: ROUTES.documents,
        icon: icon(Folder),
        activePrefix: ROUTES.documents,
      },
      {
        kind: "link",
        id: "subscription",
        title: "Subscription",
        url: ROUTES.subscription,
        icon: icon(BadgeCheck),
      },
      {
        kind: "link",
        id: "usage",
        title: "Usage",
        url: ROUTES.apiUsage,
        icon: icon(ChartColumn),
      },
      {
        kind: "group",
        id: "logs",
        title: "Logs",
        icon: icon(Logs),
        items: [
          {
            id: "logs-requests",
            title: "Requests",
            url: ROUTES.systemLogs,
            activePrefix: ROUTES.systemLogs,
          },
          { id: "logs-audit", title: "Audit", url: ROUTES.auditLog },
        ],
      },
      {
        kind: "link",
        id: "members",
        title: "Members",
        url: ROUTES.members,
        icon: icon(UsersRound),
      },
      {
        kind: "group",
        id: "api",
        title: "API",
        icon: icon(CodeXml),
        items: [
          { id: "api-models", title: "Models", url: ROUTES.apiModels },
          { id: "api-keys", title: "API keys", url: ROUTES.apiKeys },
        ],
      },
      {
        kind: "link",
        id: "rules",
        title: "Rules",
        url: ROUTES.rules,
        icon: icon(ShieldCheck),
      },
      {
        kind: "link",
        id: "billing",
        title: "Billing",
        url: ROUTES.billing,
        icon: icon(ReceiptText),
      },
    ],
  },
  {
    // Entry point to the separate admin portal. Platform administrators
    // only — workspace owners do not see it.
    id: "administration",
    platformOnly: true,
    items: [
      {
        kind: "link",
        id: "administration",
        title: "Administration",
        url: ROUTES.admin,
        icon: icon(ShieldUser),
      },
    ],
  },
  {
    id: "system",
    placement: "end",
    items: [
      {
        kind: "action",
        id: "settings",
        title: "Settings",
        icon: icon(Settings),
        action: "settings",
      },
      {
        kind: "link",
        id: "help",
        title: "Help & Support",
        url: ROUTES.help,
        icon: icon(CircleHelp),
      },
    ],
  },
]

/**
 * Sections the user may see (role-less sections are always visible).
 * `platformOnly` sections need a platform role — a workspace role is not enough.
 */
export function visibleNavSections(
  user: Pick<User, "role" | "platformRole" | "disabled"> | undefined
): NavSection[] {
  return NAV_SECTIONS.filter((s) => {
    if (s.platformOnly && !isPlatformAdmin(user)) return false
    return !s.roles || (user !== undefined && s.roles.includes(user.role))
  })
}

/** Landing page after sign-in: admin portal for platform admins, else the workspace. */
export function homeRouteFor(user: Pick<User, "platformRole" | "disabled">): string {
  return homeRouteForRole(sessionRoleOf(user))
}

/** True when `pathname` points at this link's route (incl. nested pages). */
export function isNavItemActive(item: NavLink, pathname: string): boolean {
  const path = item.url.split("?")[0]
  if (item.activePrefix) return pathname.startsWith(item.activePrefix)
  if (path === ROUTES.dashboard) return pathname === ROUTES.dashboard
  return pathname === path || pathname.startsWith(`${path}/`)
}

/** Every navigable link with the title of the group it sits in (if any). */
export type FlatNavLink = NavLink & {
  parent?: { id: string; title: string }
  icon?: ReactNode
}

export function flattenNav(
  sections: NavSection[] = NAV_SECTIONS
): FlatNavLink[] {
  return sections.flatMap((section) =>
    section.items.flatMap((item): FlatNavLink[] => {
      if (item.kind === "link") return [item]
      if (item.kind === "group")
        return item.items.map((child) => ({
          ...child,
          icon: item.icon,
          parent: { id: item.id, title: item.title },
        }))
      return []
    })
  )
}

// ── Dynamic breadcrumb metadata (spec §11) ─────────────────────────────────

export type BreadcrumbSegment = {
  label: string
  href?: string
  /** Rendered with ellipsis/truncation on narrow screens. */
  truncate?: boolean
}

/** Pages reachable outside the sidebar that still need a header title. */
const EXTRA_ROUTE_TITLES: Record<string, string> = {
  [ROUTES.quotations]: "Quotations",
  [ROUTES.extraction]: "OCR jobs",
}

export function routeTitle(pathname: string): string | undefined {
  return (
    flattenNav().find((link) => link.url.split("?")[0] === pathname)?.title ??
    EXTRA_ROUTE_TITLES[pathname]
  )
}

/** Build header breadcrumbs for the current route + query context. */
export function buildBreadcrumbs(
  pathname: string,
  context?: {
    /** Documents folder path (folder id → name chain). */
    folderPath?: { id: string; name: string }[]
    /** Open document name for /documents/[documentId]. */
    documentName?: string
    /** Help & Support deep-link section (?section=api-documentation). */
    helpSection?: string | null
  }
): BreadcrumbSegment[] {
  if (pathname === ROUTES.dashboard) return [{ label: "Home" }]

  if (pathname.startsWith(ROUTES.documents)) {
    const segments: BreadcrumbSegment[] = [
      { label: "Documents", href: ROUTES.documents },
    ]
    if (pathname.startsWith(`${ROUTES.documents}/`)) {
      segments.push({
        label: context?.documentName ?? "Document",
        truncate: true,
      })
    } else if (context?.folderPath?.length) {
      for (const folder of context.folderPath) {
        segments.push({
          label: folder.name,
          href: `${ROUTES.documents}?folderId=${folder.id}`,
          truncate: true,
        })
      }
    }
    return segments
  }

  if (pathname.startsWith(ROUTES.help)) {
    const segments: BreadcrumbSegment[] = [
      { label: "Help & Support", href: ROUTES.help },
    ]
    if (context?.helpSection === "api-documentation")
      segments.push({ label: "API Documentation" })
    return segments
  }

  // Generic case: "Group › Page" from the nav tree, e.g. "Logs › Audit".
  const link = flattenNav().find((l) => l.url.split("?")[0] === pathname)
  if (link) {
    return link.parent
      ? [{ label: link.parent.title }, { label: link.title }]
      : [{ label: link.title }]
  }
  return [{ label: EXTRA_ROUTE_TITLES[pathname] ?? "SmartOCR" }]
}

/** Help & Support section ids (shared by page + breadcrumb). */
export const HELP_SECTIONS = [
  { id: "getting-started", title: "Getting Started" },
  { id: "ocr-workspace-guide", title: "OCR Workspace Guide" },
  { id: "document-management", title: "Document Management" },
  { id: "api-documentation", title: "API Documentation" },
  { id: "faq", title: "FAQ" },
  { id: "support", title: "Support" },
] as const

