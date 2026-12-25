"use client"

import * as React from "react"
import { Suspense } from "react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { ChevronDown } from "lucide-react"

import { showProblem } from "@/lib/problem"
import { Button } from "@/components/ui/button"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  BreadcrumbEllipsis,
} from "@/components/ui/breadcrumb"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Separator } from "@/components/ui/separator"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { errorMessageOf, useQuery } from "@/lib/api/api-client"
import { initials } from "@/lib/avatar"
import { usePreferences, useT, useText } from "@/lib/preferences"
import type { Locale, Theme } from "@/lib/preferences-schema"
import { ROUTES } from "@/lib/config/env"
import { buildBreadcrumbs, type BreadcrumbSegment } from "@/lib/navigation"
import type { DriveItem, Meeting, Project, Employee, Ref } from "@/lib/api/types"
import { hasMessage } from "@/lib/i18n"
import { useSession } from "@/lib/session"
import { cn } from "@/lib/utils"
import { useSettings } from "@/components/layout/settings"
import { NotificationsDrawer } from "@/components/layout/notifications-drawer"

/** App header: sidebar toggle and breadcrumbs on the left, notifications and the account menu on the right. */

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-3 md:px-4">
      <SidebarTrigger aria-label="Toggle sidebar" />
      <Separator orientation="vertical" className="mr-1 h-5 data-vertical:self-center" />
      <HeaderBreadcrumb />

      <div className="ml-auto flex shrink-0 items-center gap-2">
        <NotificationsDrawer />
        <HeaderUserMenu />
      </div>
    </header>
  )
}

const THEMES: Theme[] = ["light", "dark", "system"]

const LANGUAGES: { value: Locale; label: string }[] = [
  { value: "en", label: "English" },
  { value: "km", label: "ភាសាខ្មែរ" },
]


/** Account menu: profile, personal settings, theme, language and sign out. */
function HeaderUserMenu() {
  const { session, logout } = useSession()
  const { openSettings } = useSettings()
  const { prefs, update, setTheme } = usePreferences()
  const t = useT()
  const tx = useText()
  const user = session?.user
  if (!user) return null

  const theme = prefs.appearance.theme
  const currentLocale = prefs.region.locale
  const shownName = user.name

  const changeLocale = async (next: Locale) => {
    try {
      await update({ region: { locale: next } })
    } catch (error) {
      showProblem(errorMessageOf(error))
    }
  }

  const avatar = (size: string, text: string) => (
    <Avatar className={cn(size, "border")}>
      {user.avatar_url ? <AvatarImage src={user.avatar_url} alt="" /> : null}
      <AvatarFallback className={text}>{initials(shownName)}</AvatarFallback>
    </Avatar>
  )

  const sub = "ml-auto text-xs text-muted-foreground"

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            className="h-8 gap-1 rounded-full bg-background py-0 pr-2 pl-1 shadow-none hover:bg-muted"
            aria-label="Account menu"
          />
        }
      >
        {avatar("size-6", "text-[11px]")}
        <ChevronDown className="size-3.5 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <div className="flex items-center gap-3 px-2 py-2">
          {avatar("size-8", "text-xs")}
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium" title={user.email}>
              {user.email}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {shownName} · {session.roles.map(tx).join(", ")}
            </span>
          </span>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => openSettings("profile")}>{t("header.account")}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => openSettings("appearance")}>{t("header.settings")}</DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              {t("header.theme")}
              <span className={sub}>{t(`appearance.${theme}`)}</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-36">
              <DropdownMenuRadioGroup value={theme} onValueChange={(value) => setTheme(value as Theme)}>
                {THEMES.map((option) => (
                  <DropdownMenuRadioItem key={option} value={option}>
                    {t(`appearance.${option}`)}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              {t("header.language")}
              <span className={sub}>
                {LANGUAGES.find((l) => l.value === currentLocale)?.label}
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-36">
              <DropdownMenuRadioGroup
                value={currentLocale}
                onValueChange={(value) => void changeLocale(value as Locale)}
              >
                {LANGUAGES.map((option) => (
                  <DropdownMenuRadioItem key={option.value} value={option.value}>
                    {option.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void logout()}>{t("header.signOut")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// ── Breadcrumbs ───────────────────────────────────────────────────────────

function HeaderBreadcrumb() {
  return (
    <Suspense fallback={<span className="text-sm text-muted-foreground">…</span>}>
      <HeaderBreadcrumbInner />
    </Suspense>
  )
}

/** The open record's address in the API, for its name in the breadcrumbs. */
function recordPath(pathname: string, folder: string | null): string | null {
  if (pathname === ROUTES.documents) return folder ? `/folders/${folder}` : null
  return /^\/(projects|employees|meetings|documents)\/[^/]+$/.test(pathname) ? pathname : null
}

function HeaderBreadcrumbInner() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const t = useT()
  const tx = useText()
  const record = useQuery<(DriveItem & { path: Ref[] }) | Project | Employee | Meeting>(recordPath(pathname, searchParams.get("folder"))).data
  const name = record ? ("title" in record ? record.title : record.name) : undefined
  const folders = record && "path" in record ? record.path : []
  const trail = buildBreadcrumbs(pathname, [
    ...folders.map((folder) => ({ label: folder.name, href: `${ROUTES.documents}?folder=${folder.id}` })),
    ...(name ? [{ label: name }] : []),
  ])
  // Home › … › parent › current: what doesn't fit in between is in the "…" menu.
  const segments: BreadcrumbSegment[] = pathname === ROUTES.dashboard ? trail : [{ label: tx("Home"), href: ROUTES.dashboard }, ...trail]
  const collapsed = segments.length > 3 ? segments.slice(1, -2) : []
  const shown = collapsed.length ? [segments[0], "more" as const, ...segments.slice(-2)] : segments
  const labelOf = (segment: BreadcrumbSegment) => {
    const key = `nav.${segment.id}`
    return segment.id && hasMessage(key) ? t(key) : segment.label
  }

  return (
    <Breadcrumb className="min-w-0 flex-1">
      <BreadcrumbList className="flex-nowrap">
        {shown.map((segment, index) => {
          if (segment === "more") {
            return (
              <React.Fragment key="more">
                <BreadcrumbSeparator className="hidden sm:block" />
                <BreadcrumbItem className="hidden shrink-0 sm:block">
                  <DropdownMenu>
                    <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label={tx("More pages")} />}>
                      <BreadcrumbEllipsis />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-auto max-w-72">
                      {collapsed.map((item, i) => (
                        <DropdownMenuItem key={`${item.label}-${i}`} disabled={!item.href} render={item.href ? <Link href={item.href} /> : undefined}>
                          <span className="truncate">{labelOf(item)}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </BreadcrumbItem>
              </React.Fragment>
            )
          }
          const last = index === shown.length - 1
          const className = cn("block truncate", !segment.id && "max-w-55")
          return (
            <React.Fragment key={`${segment.label}-${index}`}>
              {index > 0 ? <BreadcrumbSeparator className="hidden sm:block" /> : null}
              <BreadcrumbItem className={last ? "min-w-0" : "hidden shrink-0 sm:block"}>
                {segment.href && !last ? (
                  <BreadcrumbLink render={<Link href={segment.href} />} className={className}>
                    {labelOf(segment)}
                  </BreadcrumbLink>
                ) : last ? (
                  <BreadcrumbPage className={className}>{labelOf(segment)}</BreadcrumbPage>
                ) : (
                  <span>{labelOf(segment)}</span>
                )}
              </BreadcrumbItem>
            </React.Fragment>
          )
        })}
      </BreadcrumbList>
    </Breadcrumb>
  )
}
