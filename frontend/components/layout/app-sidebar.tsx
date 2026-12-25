"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"

import { Button } from "@/components/ui/button"
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import {
  ChevronRight,
  X,
  Folder,
  Search,
} from "lucide-react"
import { getApi, useDataVersion, useMockQuery } from "@/lib/api/api-client"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { ROUTES } from "@/lib/config/env"
import { OCR_STATUS_LABEL, formatRelative } from "@/lib/formatters"
import {
  flattenNav,
  isNavItemActive,
  visibleNavSections,
  type NavSection,
  type SidebarNavItem,
} from "@/lib/navigation"
import { hasMessage } from "@/lib/i18n"
import { useT } from "@/lib/preferences"
import { useSession } from "@/lib/session"
import type { Document, OcrStatus } from "@/lib/types"
import { useSettings } from "./settings"
import { WorkspaceSwitcher } from "./workspace-switcher"

/** Nav titles in the user's interface language (English title as fallback). */
function useNavLabel() {
  const t = useT()
  return (id: string, title: string) => {
    const key = `nav.${id}`
    return hasMessage(key) ? t(key) : title
  }
}

/**
 * Full sidebar system in one file:
 * - workspace switcher (fixed header)
 * - global document/page search (command palette, Ctrl/Cmd+K)
 * - navigation from `lib/navigation.tsx` (+ System group)
 * - logout action in the workspace switcher menu
 * - `collapsible="icon"` + SidebarRail for icon-only collapse
 */

const OCR_BADGE_TONE: Record<OcrStatus, string> = {
  not_processed: "text-muted-foreground",
  queued: "text-blue-600 dark:text-blue-400",
  processing: "text-blue-600 dark:text-blue-400",
  needs_review: "text-amber-700 dark:text-amber-400",
  completed: "text-emerald-700 dark:text-emerald-400",
  failed: "text-red-600 dark:text-red-400",
}

function SidebarSearch() {
  const { session } = useSession()
  // Palette entries come from the same nav tree as the sidebar.
  const navigationActions = React.useMemo(
    () => flattenNav(visibleNavSections(session?.user)),
    [session?.user]
  )
  const [open, setOpen] = React.useState(false)
  const [searchTerm, setSearchTerm] = React.useState("")
  const router = useRouter()
  const { state, isMobile } = useSidebar()
  const collapsed = state === "collapsed" && !isMobile
  const version = useDataVersion()
  const debouncedSearch = useDebouncedValue(searchTerm, 200)
  const results = useMockQuery(
    () => getApi().documents.searchAll(debouncedSearch),
    [debouncedSearch, version]
  )

  // Global shortcut: Ctrl/Cmd + K (kept working from anywhere in the shell).
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        setOpen((value) => !value)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  const navigate = React.useCallback(
    (url: string) => {
      setOpen(false)
      router.push(url)
    },
    [router]
  )

  const trigger = collapsed ? (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Search (Ctrl+K)"
            className="mx-auto"
          />
        }
      >
        <Search className="size-3" />
      </TooltipTrigger>
      <TooltipContent side="right">
        <p>Search</p>
        <span className="ml-2 text-muted-foreground">Ctrl K</span>
      </TooltipContent>
    </Tooltip>
  ) : (
    <Button
      variant="outline"
      className="h-7 w-full justify-start px-2 text-muted-foreground"
      onClick={() => setOpen(true)}
      aria-label="Search documents and pages"
    >
      <Search className="size-3.5" />
      <span className="flex-1 text-left text-xs">Search</span>
      <kbd className="pointer-events-none font-mono text-[10px] text-muted-foreground">
        Ctrl K
      </kbd>
    </Button>
  )

  return (
    <>
      <SidebarMenu>
        <SidebarMenuItem>{trigger}</SidebarMenuItem>
      </SidebarMenu>

      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Search"
        description="Search documents and navigate"
      >
        <div className="relative">
          <CommandInput
            placeholder="Search documents, folders and pages…"
            value={searchTerm}
            onValueChange={setSearchTerm}
          />
          {searchTerm ? (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Clear search"
              className="absolute top-1/2 right-2 -translate-y-1/2"
              onClick={() => setSearchTerm("")}
            >
              <X className="size-3.5" />
            </Button>
          ) : null}
        </div>
        <CommandList>
          <CommandEmpty>
            {searchTerm
              ? `No results match “${searchTerm}”.`
              : "Type to search the workspace."}
          </CommandEmpty>
          <CommandGroup heading="Documents">
            {(results.data ?? []).map((doc: Document) => (
              <CommandItem
                key={doc.id}
                value={`${doc.name} ${doc.category}`}
                onSelect={() => navigate(ROUTES.documentDetail(doc.id))}
              >
                <span className="mr-2 opacity-60">
                  <Folder className="size-4" />
                </span>
                <span className="min-w-0 flex-1 truncate" lang="und">
                  {doc.name}
                </span>
                <span className={`text-xs ${OCR_BADGE_TONE[doc.ocrStatus]}`}>
                  {OCR_STATUS_LABEL[doc.ocrStatus]}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Navigation">
            {navigationActions.map((item) => {
              const label = item.parent
                ? `${item.parent.title} › ${item.title}`
                : item.title
              return (
                <CommandItem
                  key={item.id}
                  value={label}
                  onSelect={() => navigate(item.url)}
                >
                  <span className="mr-2 [&_svg]:size-4">{item.icon}</span>
                  {label}
                </CommandItem>
              )
            })}
          </CommandGroup>
          <CommandGroup heading="Recent activity">
            <RecentActivityItems onNavigate={navigate} />
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  )
}

function RecentActivityItems({
  onNavigate,
}: {
  onNavigate: (url: string) => void
}) {
  const version = useDataVersion()
  const activity = useMockQuery(
    () => getApi().reports.listActivity(5),
    [version]
  )
  if ((activity.data ?? []).length === 0) return null
  return (
    <>
      {(activity.data ?? []).map((event) => (
        <CommandItem
          key={event.id}
          value={event.message}
          disabled={!event.documentId}
          onSelect={() =>
            event.documentId &&
            onNavigate(ROUTES.documentDetail(event.documentId))
          }
          className={event.documentId ? "" : "opacity-60"}
        >
          <span className="min-w-0 flex-1 truncate text-xs">
            {event.message}
          </span>
          <span className="text-[10px] text-muted-foreground">
            {formatRelative(event.at)}
          </span>
        </CommandItem>
      ))}
    </>
  )
}

/** A collapsible nav group (e.g. Logs › Activity, Audit) with a guide line. */
function SidebarNavGroup({
  item,
  pathname,
  onNavigate,
}: {
  item: Extract<SidebarNavItem, { kind: "group" }>
  pathname: string
  onNavigate: () => void
}) {
  const { state, isMobile } = useSidebar()
  const navLabel = useNavLabel()
  const title = navLabel(item.id, item.title)
  const active = item.items.some((child) => isNavItemActive(child, pathname))
  // Open by default while one of its pages is current; the user can toggle.
  const [userOpen, setUserOpen] = React.useState<boolean | null>(null)
  const open = userOpen ?? active

  // Icon-only sidebar: sub-items are hidden, so the icon opens the first page.
  if (state === "collapsed" && !isMobile) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          isActive={active}
          tooltip={title}
          render={<Link href={item.items[0].url} onClick={onNavigate} />}
        >
          {item.icon}
          <span>{title}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    )
  }

  return (
    <Collapsible
      open={open}
      onOpenChange={setUserOpen}
      className="group/collapsible"
      render={<SidebarMenuItem />}
    >
      <CollapsibleTrigger render={<SidebarMenuButton tooltip={title} />}>
        {item.icon}
        <span>{title}</span>
        <ChevronRight className="ml-auto size-3.5 text-muted-foreground transition-transform duration-200 group-data-open/collapsible:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <SidebarMenuSub className="mt-1">
          {item.items.map((child) => (
            <SidebarMenuSubItem key={child.id}>
              <SidebarMenuSubButton
                isActive={isNavItemActive(child, pathname)}
                render={<Link href={child.url} onClick={onNavigate} />}
              >
                <span>{navLabel(child.id, child.title)}</span>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  )
}

function SidebarNavSection({ section }: { section: NavSection }) {
  const pathname = usePathname()
  const { isMobile, setOpenMobile } = useSidebar()
  const { openSettings } = useSettings()
  const navLabel = useNavLabel()

  // Close the mobile off-canvas sidebar after navigating.
  const handleNavigate = () => {
    if (isMobile) setOpenMobile(false)
  }

  return (
    <SidebarGroup
      className={section.placement === "end" ? "mt-auto" : undefined}
    >
      {section.label ? (
        <SidebarGroupLabel>{section.label}</SidebarGroupLabel>
      ) : null}
      <SidebarGroupContent>
        <SidebarMenu className="gap-1">
          {section.items.map((item) => {
            if (item.kind === "group") {
              return (
                <SidebarNavGroup
                  key={item.id}
                  item={item}
                  pathname={pathname}
                  onNavigate={handleNavigate}
                />
              )
            }
            if (item.kind === "action") {
              return (
                <SidebarMenuItem key={item.id}>
                  <SidebarMenuButton
                    tooltip={navLabel(item.id, item.title)}
                    onClick={() => {
                      handleNavigate()
                      openSettings()
                    }}
                  >
                    {item.icon}
                    <span>{navLabel(item.id, item.title)}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )
            }
            return (
              <SidebarMenuItem key={item.id}>
                <SidebarMenuButton
                  isActive={isNavItemActive(item, pathname)}
                  tooltip={navLabel(item.id, item.title)}
                  render={<Link href={item.url} onClick={handleNavigate} />}
                >
                  {item.icon}
                  <span>{navLabel(item.id, item.title)}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

function FooterSettingsButton() {
  const { openSettings } = useSettings()
  return (
    <Button
      variant="outline"
      size="sm"
      className="w-full bg-background group-data-[collapsible=icon]:hidden"
      onClick={() => openSettings()}
    >
      Workspace settings
    </Button>
  )
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { session } = useSession()
  const sections = visibleNavSections(session?.user)
  return (
    <Sidebar variant="inset" collapsible="icon" {...props}>
      <SidebarHeader className="gap-3">
        <WorkspaceSwitcher />
        <SidebarSearch />
      </SidebarHeader>
      <SidebarContent>
        {sections.map((section) => (
          <SidebarNavSection key={section.id} section={section} />
        ))}
      </SidebarContent>
      <SidebarFooter>
        <FooterSettingsButton />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

