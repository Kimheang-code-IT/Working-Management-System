"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Bell, BellRing, CalendarDays, CheckCheck, ClipboardList, Clock, FileCheck, FolderOpen, ListChecks, X, type LucideIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { api, lookForNews, useAction, useQuery } from "@/lib/api/api-client"
import type { Notification, NotificationList, NotificationType } from "@/lib/api/types"
import { formatRelative } from "@/lib/formatters"
import { useText } from "@/lib/preferences"
import { cn } from "@/lib/utils"

/** Header bell with an unread dot, and the right-side inbox: newest first, All/Unread, mark read. */

const BLUE = "bg-blue-500/10 text-blue-600 dark:text-blue-400"
const AMBER = "bg-amber-500/10 text-amber-700 dark:text-amber-400"
const GREEN = "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
const VIOLET = "bg-violet-500/10 text-violet-600 dark:text-violet-400"

const TYPE_META: Record<NotificationType, { icon: LucideIcon; tone: string }> = {
  task_assigned: { icon: ListChecks, tone: BLUE },
  request_submitted: { icon: ClipboardList, tone: AMBER },
  request_decided: { icon: FileCheck, tone: GREEN },
  document_shared: { icon: FolderOpen, tone: BLUE },
  meeting_scheduled: { icon: CalendarDays, tone: VIOLET },
  meeting_reminder: { icon: BellRing, tone: VIOLET },
  missing_checkout: { icon: Clock, tone: AMBER },
}

const POLL_MS = 60_000

export function NotificationsDrawer() {
  const tx = useText()
  const router = useRouter()
  const { data, error, loading } = useQuery<NotificationList>("/notifications", { page_size: 50 })
  const { pending, run } = useAction()
  const [open, setOpen] = React.useState(false)
  const [filter, setFilter] = React.useState<"all" | "unread">("all")

  // Looks for new notifications while the page is visible.
  React.useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && lookForNews(), POLL_MS)
    return () => clearInterval(timer)
  }, [])

  const unreadCount = data?.unread ?? 0
  const shown = (data?.items ?? []).filter((item) => filter === "all" || !item.read_at)

  const openItem = (item: Notification) => {
    if (!item.read_at) void run(() => api.post(`/notifications/${item.id}/read`))
    if (!item.link) return
    setOpen(false)
    router.push(item.link)
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className="relative"
            aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"}
          />
        }
      >
        <Bell className="size-4" />
        {unreadCount > 0 ? (
          <span className="absolute top-1 right-1 size-2 rounded-full bg-red-500 ring-2 ring-background" />
        ) : null}
      </SheetTrigger>

      <SheetContent side="right" showCloseButton={false} className="w-full gap-0 p-0 sm:max-w-md">
        <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
          <div className="min-w-0">
            <SheetTitle className="text-base font-semibold">{tx("Notifications")}</SheetTitle>
            <SheetDescription className="sr-only">{tx("What happened in your workspace")}</SheetDescription>
          </div>
          <SheetClose
            render={<Button variant="ghost" size="icon-sm" aria-label="Close notifications" />}
          >
            <X className="size-4" />
          </SheetClose>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-5 py-2.5">
          <div role="group" aria-label="Filter notifications" className="flex rounded-lg bg-muted p-0.5">
            {(["all", "unread"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className={cn(
                  "rounded-md px-3 py-1 text-sm whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  filter === value
                    ? "bg-background shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {value === "all" ? tx("All") : `${tx("Unread")}${unreadCount ? ` (${unreadCount})` : ""}`}
              </button>
            ))}
          </div>
          <Button variant="ghost" size="sm" disabled={!unreadCount || pending} onClick={() => void run(() => api.post("/notifications/read-all"))}>
            <CheckCheck className="size-4" />
            {tx("Mark all as read")}
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {loading ? (
            <ul aria-hidden="true">
              {Array.from({ length: 6 }, (_, i) => (
                <li key={i} className="flex gap-3 px-5 py-4">
                  <span className="size-10 shrink-0 animate-pulse rounded-full bg-muted" />
                  <span className="flex-1 space-y-2 pt-1">
                    <span className="block h-3.5 w-1/3 animate-pulse rounded bg-muted" />
                    <span className="block h-3.5 w-2/3 animate-pulse rounded bg-muted" />
                  </span>
                </li>
              ))}
            </ul>
          ) : error ? (
            <EmptyMessage title={tx("Couldn't load notifications")} text={error} />
          ) : shown.length === 0 ? (
            <EmptyMessage
              title={tx(filter === "unread" ? "You're all caught up" : "No notifications yet")}
              text={tx("New activity will show up here.")}
            />
          ) : (
            <ul>
              {shown.map((item) => {
                const { icon: Icon, tone } = TYPE_META[item.type]
                const unread = !item.read_at
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => openItem(item)}
                      className="flex w-full gap-3 px-5 py-4 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50"
                    >
                      <span className="relative shrink-0">
                        <span className={cn("flex size-10 items-center justify-center rounded-full", tone)}>
                          <Icon className="size-4" />
                        </span>
                        {unread ? (
                          <span className="absolute top-0 right-0 size-2.5 rounded-full bg-red-500 ring-2 ring-popover" role="img" aria-label={tx("Unread")} />
                        ) : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-3">
                          <span className={cn("truncate", unread ? "font-medium" : "text-foreground/80")}>{item.title}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">{formatRelative(item.created_at, tx)}</span>
                        </span>
                        <span className="mt-0.5 line-clamp-2 text-muted-foreground" lang="und">
                          {item.message}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function EmptyMessage({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col items-center px-8 py-16 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Bell className="size-4" />
      </span>
      <p className="mt-3 font-medium">{title}</p>
      <p className="mt-1 text-muted-foreground">{text}</p>
    </div>
  )
}
