"use client"

import Link from "next/link"
import { Check, ChevronDown, Command, LogOut } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar"
import { useQuery } from "@/lib/api/api-client"
import type { Workspace } from "@/lib/api/types"
import { ROUTES } from "@/lib/config/env"
import { useText } from "@/lib/preferences"
import { useSession } from "@/lib/session"

function WorkspaceMark({ name, logo, className }: { name: string; logo: string | null; className: string }) {
  return (
    <span aria-hidden="true" className={`flex aspect-square size-6 shrink-0 items-center justify-center overflow-hidden rounded-md font-medium ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small data URL */}
      {logo ? <img src={logo} alt="" className="size-full object-cover" /> : name.trim().charAt(0).toUpperCase() || "W"}
    </span>
  )
}

/** Workspace menu at the top of the sidebar. A company has one workspace. */
export function WorkspaceSwitcher() {
  const { session, logout } = useSession()
  const tx = useText()
  const workspaces = useQuery<Workspace[]>("/workspaces")
  if (!session) return null
  const { name, logo_url } = session.workspace

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<SidebarMenuButton className="h-10 pr-2 pl-2.5 aria-expanded:bg-sidebar-accent" title={name} aria-label={`Workspace: ${name}`} />}
          >
            <WorkspaceMark name={name} logo={logo_url} className="bg-sidebar-accent text-[14px] text-foreground" />
            <span className="min-w-0 flex-1 truncate text-left text-sm font-medium text-foreground" lang="und">
              {name}
            </span>
            <ChevronDown className="ml-auto size-4 shrink-0 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-64 min-w-(--sidebar-width)" side="bottom" align="start" sideOffset={4}>
            <DropdownMenuGroup className="max-h-72 overflow-y-auto">
              {workspaces.error ? <p className="px-2 py-1.5 text-xs text-muted-foreground">{workspaces.error}</p> : null}
              {(workspaces.data ?? []).map((workspace) => (
                <DropdownMenuItem key={workspace.id} className="gap-2">
                  <WorkspaceMark name={workspace.name} logo={workspace.logo_url} className="border text-xs" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm" lang="und">
                      {workspace.name}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">{workspace.roles.map(tx).join(", ")}</span>
                  </span>
                  {workspace.current ? <Check className="size-4" aria-label="Current workspace" /> : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem render={<Link href={ROUTES.dashboard} />}>
              <Command className="size-4" />
              {tx("Open dashboard")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => void logout()}>
              <LogOut className="size-4" />
              {tx("Sign out")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
