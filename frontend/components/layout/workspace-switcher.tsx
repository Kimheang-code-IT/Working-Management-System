"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Check, ChevronDown, Command, LogOut, SquarePlus } from "lucide-react"

import { showProblem } from "@/lib/problem"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar"
import { errorMessageOf, getApi, useMockQuery } from "@/lib/api/api-client"
import { ROUTES } from "@/lib/config/env"
import { WORKSPACE_ROLE_LABEL } from "@/lib/permissions"
import { useSession } from "@/lib/session"

const initial = (name: string) => name.trim().charAt(0).toUpperCase() || "W"

/** Workspace menu at the top of the sidebar: switch, create, log out. */
export function WorkspaceSwitcher() {
  const { session, logout, refresh } = useSession()
  const router = useRouter()
  const workspaces = useMockQuery(() => getApi().workspaces.list(), [session?.workspace?.id])
  const [creating, setCreating] = React.useState(false)
  const [busy, setBusy] = React.useState(false)

  const currentName = session?.workspace?.name ?? "Workspace"

  /** Opens a workspace; the app shell remounts because the session changes. */
  const open = async (id: string) => {
    await getApi().workspaces.switchTo(id)
    // Home exists in every workspace; the current page (a document) may not.
    router.push(ROUTES.dashboard)
    await refresh()
  }

  const select = async (id: string) => {
    if (id === session?.workspace?.id || busy) return
    setBusy(true)
    try {
      await open(id)
    } catch (error) {
      showProblem(errorMessageOf(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                className="h-10 pr-2 pl-2.5 aria-expanded:bg-sidebar-accent"
                title={currentName}
                aria-label={`Workspace: ${currentName}`}
              />
            }
          >
            <span
              aria-hidden="true"
              className="flex aspect-square size-6 shrink-0 items-center justify-center rounded-md bg-sidebar-accent text-[14px] font-medium text-foreground"
            >
              {initial(currentName)}
            </span>
            <span className="min-w-0 flex-1 truncate text-left text-sm font-medium text-foreground" lang="und">
              {currentName}
            </span>
            <ChevronDown className="ml-auto size-4 shrink-0 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-64 min-w-(--sidebar-width)"
            side="bottom"
            align="start"
            sideOffset={4}
          >
            <DropdownMenuGroup className="max-h-72 overflow-y-auto">
              {workspaces.error ? (
                <p className="px-2 py-1.5 text-xs text-muted-foreground">{workspaces.error}</p>
              ) : null}
              {(workspaces.data ?? []).map((w) => (
                <DropdownMenuItem
                  key={w.id}
                  className="gap-2"
                  disabled={busy}
                  onClick={() => void select(w.id)}
                >
                  <span
                    aria-hidden="true"
                    className="flex size-6 shrink-0 items-center justify-center rounded-md border text-xs font-medium"
                  >
                    {initial(w.name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm" lang="und">
                      {w.name}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {WORKSPACE_ROLE_LABEL[w.role]}
                    </span>
                  </span>
                  {w.id === session?.workspace?.id ? <Check className="size-4" aria-label="Current workspace" /> : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => setCreating(true)}>
                <SquarePlus className="size-4" />
                New workspace
              </DropdownMenuItem>
              <DropdownMenuItem render={<Link href={ROUTES.dashboard} />}>
                <Command className="size-4" />
                Open workspace home
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => void logout()}>
              <LogOut className="size-4" />
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>

      {creating ? <NewWorkspaceDialog onClose={() => setCreating(false)} onCreated={open} /> : null}
    </SidebarMenu>
  )
}

function NewWorkspaceDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (id: string) => Promise<void>
}) {
  const [name, setName] = React.useState("")
  const [error, setError] = React.useState<string>()
  const [pending, setPending] = React.useState(false)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setError(undefined)
    try {
      const workspace = await getApi().workspaces.create(name)
      onClose()
      await onCreated(workspace.id)
    } catch (err) {
      setError(errorMessageOf(err))
      setPending(false)
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <form noValidate className="grid gap-5" onSubmit={(event) => void submit(event)}>
          <DialogHeader>
            <DialogTitle>New workspace</DialogTitle>
            <DialogDescription>
              Starts empty, with its own documents, members and settings. You&apos;ll be the owner.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="workspace-name">Name</FieldLabel>
            <Input
              id="workspace-name"
              value={name}
              maxLength={60}
              autoFocus
              placeholder="e.g. Accounting"
              aria-invalid={!!error}
              onChange={(event) => {
                setName(event.currentTarget.value)
                setError(undefined)
              }}
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Creating…" : "Create workspace"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
