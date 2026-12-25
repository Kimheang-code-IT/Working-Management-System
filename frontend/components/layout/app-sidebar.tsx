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
  SidebarGroup,
  SidebarGroupContent,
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
  FileText,
  Folder,
  FolderKanban,
  ListChecks,
  Search,
  Settings,
  X,
} from "lucide-react"
import { useQuery } from "@/lib/api/api-client"
import type { DriveItem, Page, Project, Task } from "@/lib/api/types"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { ROUTES } from "@/lib/config/env"
import {
  flattenNav,
  isNavItemActive,
  visibleNavSections,
  type NavSection,
  type SidebarNavItem,
} from "@/lib/navigation"
import { hasMessage } from "@/lib/i18n"
import { useT, useText } from "@/lib/preferences"
import { useAccess, useSession } from "@/lib/session"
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
 * - global search (command palette, Ctrl/Cmd+K)
 * - navigation from `lib/navigation.tsx` (+ System group)
 * - logout action in the workspace switcher menu
 * - `collapsible="icon"` + SidebarRail for icon-only collapse
 */

function SidebarSearch() {
  const { session } = useSession()
  const { openSettings } = useSettings()
  const navLabel = useNavLabel()
  const tx = useText()
  // Palette entries come from the same nav tree as the sidebar.
  const navigationActions = React.useMemo(() => flattenNav(visibleNavSections(session)), [session])
  const [open, setOpen] = React.useState(false)
  const [searchTerm, setSearchTerm] = React.useState("")
  const router = useRouter()
  const { state, isMobile } = useSidebar()
  const collapsed = state === "collapsed" && !isMobile
  const { can } = useAccess()
  const q = useDebouncedValue(searchTerm.trim(), 200)
  const search = (permission: string, path: string) => (open && q && can(permission) ? path : null)
  const projects = useQuery<Page<Project>>(search("projects.view", "/projects"), { q, page_size: 5 })
  const tasks = useQuery<Page<Task>>(search("tasks.view", "/tasks"), { q, page_size: 5 })
  const documents = useQuery<Page<DriveItem>>(search("documents.view", "/documents"), { q, view: "all", page_size: 5 })
  const results = [
    {
      heading: "Projects",
      items: (projects.data?.items ?? []).map((p) => ({ id: p.id, label: p.name, note: p.code, url: ROUTES.project(p.id), icon: <FolderKanban className="size-4" /> })),
    },
    {
      heading: "Tasks",
      items: (tasks.data?.items ?? []).map((task) => ({ id: task.id, label: task.title, note: task.code, url: `${ROUTES.project(task.project.id)}?task=${task.id}`, icon: <ListChecks className="size-4" /> })),
    },
    {
      heading: "Documents",
      items: (documents.data?.items ?? []).map((d) => ({
        id: d.id, label: d.name, note: d.owner.name,
        url: d.kind === "file" ? ROUTES.documentDetail(d.id) : `${ROUTES.documents}?folder=${d.id}`,
        icon: d.kind === "file" ? <FileText className="size-4" /> : <Folder className="size-4" />,
      })),
    },
  ]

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
        <p>{tx("Search")}</p>
        <span className="ml-2 text-muted-foreground">Ctrl K</span>
      </TooltipContent>
    </Tooltip>
  ) : (
    <Button
      variant="outline"
      className="h-7 w-full justify-start px-2 text-muted-foreground"
      onClick={() => setOpen(true)}
      aria-label="Search the workspace"
    >
      <Search className="size-3.5" />
      <span className="flex-1 text-left text-xs">{tx("Search")}</span>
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
        description="Search the workspace and open pages"
      >
        <div className="relative">
          <CommandInput
            placeholder="Search projects, tasks, documents and pages…"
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
          {results.map(({ heading, items }) =>
            items.length ? (
              <CommandGroup key={heading} heading={tx(heading)}>
                {items.map((item) => (
                  // The search text is part of the value, so the palette's own filter keeps what the API found.
                  <CommandItem key={item.id} value={`${item.label} ${item.note} ${q} ${item.id}`} onSelect={() => navigate(item.url)}>
                    <span className="mr-2 opacity-60">{item.icon}</span>
                    <span className="min-w-0 flex-1 truncate" lang="und">
                      {item.label}
                    </span>
                    <span className="text-xs text-muted-foreground">{item.note}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null
          )}
          <CommandGroup heading="Navigation">
            {navigationActions.map((item) => {
              const label = item.parent
                ? `${navLabel(item.parent.id, item.parent.title)} › ${navLabel(item.id, item.title)}`
                : navLabel(item.id, item.title)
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
            <CommandItem
              value={navLabel("settings", "Settings")}
              onSelect={() => {
                setOpen(false)
                openSettings()
              }}
            >
              <span className="mr-2 [&_svg]:size-4"><Settings /></span>
              {navLabel("settings", "Settings")}
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  )
}

/** A collapsible nav group (e.g. Projects › All Projects) with a guide line. */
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

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { session } = useSession()
  const sections = visibleNavSections(session)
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
      <SidebarRail />
    </Sidebar>
  )
}

