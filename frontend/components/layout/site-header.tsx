"use client"

import * as React from "react"
import { Suspense } from "react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { BadgeCheck, BookOpen, ChevronDown } from "lucide-react"

import { showProblem } from "@/lib/problem"
import { Button } from "@/components/ui/button"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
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
import { errorMessageOf, getApi, useMockQuery } from "@/lib/api/api-client"
import { initials } from "@/lib/avatar"
import { useSubscription } from "@/hooks/use-subscription"
import { usePreferences, useT } from "@/lib/preferences"
import type { Locale, Theme } from "@/lib/preferences-schema"
import { ROUTES } from "@/lib/config/env"
import { buildBreadcrumbs, type BreadcrumbSegment } from "@/lib/navigation"
import { WORKSPACE_ROLE_LABEL, isPlatformAdmin, platformRoleLabel } from "@/lib/permissions"
import { useSession } from "@/lib/session"
import { cn } from "@/lib/utils"
import { AssistantIcon } from "@/components/assistant/assistant-icon"
import { useAssistant } from "@/components/assistant/assistant-context"
import { useSettings } from "@/components/layout/settings"
import { NotificationsDrawer } from "@/components/layout/notifications-drawer"

/**
 * App header:
 * - left: sidebar toggle + breadcrumbs (route metadata + page context)
 * - right: API docs pill, plan pill → Billing, AI assistant, notifications drawer, and the
 *   account menu (account, workspace, theme, language, support, status,
 *   sign out). Theme moved into the account menu.
 */

const pill =
  "h-8 gap-2 rounded-full border bg-background px-3 text-sm font-normal shadow-none hover:bg-muted"

export function SiteHeader() {
  const { planName } = useSubscription()
  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-3 md:px-4">
      <SidebarTrigger aria-label="Toggle sidebar" />
      <Separator orientation="vertical" className="mr-1 h-5 data-vertical:self-center" />
      <HeaderBreadcrumb />

      <div className="ml-auto flex shrink-0 items-center gap-2">
        <Button
          variant="outline"
          className={cn(pill, "hidden lg:inline-flex")}
          nativeButton={false}
          render={<Link href={ROUTES.apiDocs} />}
        >
          <BookOpen className="size-4 text-muted-foreground" />
          API documentation
        </Button>
        <Button
          variant="outline"
          className={cn(pill, "hidden md:inline-flex")}
          nativeButton={false}
          render={<Link href={ROUTES.billing} />}
        >
          <BadgeCheck className="size-4 text-muted-foreground" />
          <span>{planName} plan</span>
          <span className="text-muted-foreground" aria-hidden="true">
            ·
          </span>
          Billing
        </Button>
        <AssistantButton />
        <NotificationsDrawer />
        <HeaderUserMenu />
      </div>
    </header>
  )
}

function AssistantButton() {
  const t = useT()
  const { open, setOpen } = useAssistant()
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="rounded-full aria-expanded:bg-blue-100 dark:aria-expanded:bg-blue-950"
      aria-label={t("assistant.title")}
      title={t("assistant.title")}
      aria-expanded={open}
      aria-controls="assistant-panel"
      onClick={() => setOpen(!open)}
    >
      <AssistantIcon className="size-4.5 text-blue-600 dark:text-blue-400" />
    </Button>
  )
}

const THEMES: Theme[] = ["light", "dark", "system"]

const LANGUAGES: { value: Locale; label: string }[] = [
  { value: "en", label: "English" },
  { value: "km", label: "ភាសាខ្មែរ" },
]


/**
 * Account menu: avatar pill → account, workspace, theme, language, support.
 * Platform administrators also get the workspace ↔ admin portal switch.
 */
export function HeaderUserMenu({ portal = "workspace" }: { portal?: "workspace" | "admin" }) {
  const { session, logout } = useSession()
  const { openSettings } = useSettings()
  const { prefs, update, setTheme } = usePreferences()
  const t = useT()
  const user = session?.user
  if (!user) return null

  const theme = prefs.appearance.theme
  const currentLocale = prefs.region.locale
  const shownName = user.displayName || user.name

  const changeLocale = async (next: Locale) => {
    try {
      await update({ region: { locale: next } })
    } catch (error) {
      showProblem(errorMessageOf(error))
    }
  }

  const avatar = (size: string, text: string) => (
    <Avatar className={cn(size, "border")}>
      {user.avatarUrl ? <AvatarImage src={user.avatarUrl} alt="" /> : null}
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
              {shownName} ·{" "}
              {user.platformRole ? platformRoleLabel(user.platformRole) : WORKSPACE_ROLE_LABEL[user.role]}
            </span>
          </span>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => openSettings("profile")}>{t("header.account")}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => openSettings("appearance")}>{t("header.settings")}</DropdownMenuItem>
          {portal === "admin" ? (
            <DropdownMenuItem render={<Link href={ROUTES.dashboard} />}>Back to workspace</DropdownMenuItem>
          ) : (
            <DropdownMenuItem render={<Link href={ROUTES.members} />}>Workspace</DropdownMenuItem>
          )}
          {isPlatformAdmin(user) && portal === "workspace" ? (
            <DropdownMenuItem render={<Link href={ROUTES.admin} />}>Administration</DropdownMenuItem>
          ) : null}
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
        <DropdownMenuGroup>
          <DropdownMenuItem render={<Link href={ROUTES.help} />}>Help &amp; docs</DropdownMenuItem>
          <DropdownMenuItem render={<Link href={`${ROUTES.help}?section=support`} />}>
            Contact support
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void logout()}>{t("header.signOut")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// ── Breadcrumbs (merged from layout/header-breadcrumb.tsx) ─────────────────

function HeaderBreadcrumb() {
  return (
    <Suspense
      fallback={<span className="text-sm text-muted-foreground">…</span>}
    >
      <HeaderBreadcrumbInner />
    </Suspense>
  )
}

function HeaderBreadcrumbInner() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const folderId = pathname.startsWith(ROUTES.documents)
    ? searchParams.get("folderId")
    : null
  const helpSection = pathname.startsWith(ROUTES.help)
    ? searchParams.get("section")
    : null

  const folderPath = useMockQuery(
    () =>
      folderId ? getApi().documents.getPath(folderId) : Promise.resolve([]),
    [folderId]
  )

  const documentName = useMockQuery(() => {
    if (!pathname.startsWith(`${ROUTES.documents}/`))
      return Promise.resolve(undefined)
    const documentId = pathname.split("/").pop() ?? ""
    return getApi()
      .documents.get(documentId)
      .then((item) => item.name)
      .catch(() => undefined)
  }, [pathname])

  const segments = buildBreadcrumbs(pathname, {
    folderPath: (folderPath.data ?? []).map((f) => ({
      id: f.id,
      name: f.name,
    })),
    documentName: documentName.data,
    helpSection,
  })

  return (
    <Breadcrumb className="min-w-0 flex-1">
      <BreadcrumbList className="flex-nowrap">
        {segments.map((segment, index) => (
          <React.Fragment key={`${segment.label}-${index}`}>
            {index > 0 ? (
              <BreadcrumbSeparator className="hidden sm:block" />
            ) : null}
            <BreadcrumbItem
              className={
                index < segments.length - 1
                  ? "hidden shrink-0 sm:block"
                  : "min-w-0"
              }
            >
              {segment.href && index < segments.length - 1 ? (
                <BreadcrumbLink
                  render={<Link href={segment.href} />}
                  className={cnMax(segment)}
                >
                  {segment.label}
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage className={cnMax(segment)}>
                  {segment.label}
                </BreadcrumbPage>
              )}
            </BreadcrumbItem>
          </React.Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  )
}

function cnMax(segment: BreadcrumbSegment): string {
  return segment.truncate
    ? "block max-w-55 truncate"
    : "block truncate"
}

