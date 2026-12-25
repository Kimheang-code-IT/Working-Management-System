"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import {
  Bell,
  CheckCheck,
  CircleAlert,
  CircleCheck,
  Download,
  FilePen,
  FolderPlus,
  KeyRound,
  Loader,
  RotateCcw,
  Trash2,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { useStoredState } from "@/hooks/use-stored-state"
import { getApi, useDataVersion, useMockQuery } from "@/lib/api/api-client"
import { ROUTES } from "@/lib/config/env"
import { formatRelative } from "@/lib/formatters"
import { usePreferences } from "@/lib/preferences"
import type { NotificationTopic } from "@/lib/preferences-schema"
import type { ActivityEvent } from "@/lib/types"
import { cn } from "@/lib/utils"

/**
 * Header bell + right-side notifications drawer (newest first) with an unread
 * dot, relative time, All/Unread filter and "Mark all as read". Read state is
 * a timestamp stored in this browser. The admin portal has its own feed: see
 * components/admin/admin-notifications.tsx.
 */

const READ_AT_KEY = "smartocr.notifications.readAt.v1"

const TYPE_META: Record<
  ActivityEvent["type"],
  { title: string; icon: LucideIcon; tone: string }
> = {
  document_uploaded: { title: "Document uploaded", icon: Upload, tone: "bg-blue-500/10 text-blue-600 dark:text-blue-400" },
  folder_created: { title: "Folder created", icon: FolderPlus, tone: "bg-amber-500/10 text-amber-700 dark:text-amber-400" },
  ocr_started: { title: "OCR started", icon: Loader, tone: "bg-blue-500/10 text-blue-600 dark:text-blue-400" },
  ocr_completed: { title: "OCR completed", icon: CircleCheck, tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" },
  ocr_failed: { title: "OCR failed", icon: CircleAlert, tone: "bg-red-500/10 text-red-600 dark:text-red-400" },
  document_trashed: { title: "Moved to trash", icon: Trash2, tone: "bg-muted text-muted-foreground" },
  document_restored: { title: "Document restored", icon: RotateCcw, tone: "bg-muted text-muted-foreground" },
  extraction_saved: { title: "Corrections saved", icon: FilePen, tone: "bg-violet-500/10 text-violet-600 dark:text-violet-400" },
  export_created: { title: "Export ready", icon: Download, tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" },
  key_created: { title: "API key created", icon: KeyRound, tone: "bg-muted text-muted-foreground" },
  key_revoked: { title: "API key revoked", icon: KeyRound, tone: "bg-red-500/10 text-red-600 dark:text-red-400" },
}

/** Events that belong to a notification topic follow its in-app setting. */
const EVENT_TOPIC: Partial<Record<ActivityEvent["type"], NotificationTopic>> = {
  ocr_completed: "ocr_completed",
  ocr_failed: "ocr_failed",
  key_created: "api_usage",
  key_revoked: "api_usage",
}

/** Workspace (client) bell: documents, OCR and API-key activity. */
export function NotificationsDrawer() {
  const version = useDataVersion()
  const activity = useMockQuery(() => getApi().reports.listActivity(50), [version])
  const { prefs } = usePreferences()

  const items = (activity.data ?? [])
    .filter((event) => {
      const topic = EVENT_TOPIC[event.type]
      return !topic || prefs.notifications[topic].inApp
    })
    .map((event) => ({
      id: event.id,
      at: event.at,
      message: event.message,
      href: event.documentId ? ROUTES.documentDetail(event.documentId) : undefined,
      ...TYPE_META[event.type],
    }))

  return (
    <NotificationsPanel
      items={items}
      loading={activity.loading}
      error={activity.error}
      readAtKey={READ_AT_KEY}
      description="Recent activity in this workspace"
      emptyText="Upload a document or run OCR to see activity here."
    />
  )
}

export type NotificationItem = {
  id: string
  at: string
  title: string
  message: string
  icon: LucideIcon
  tone: string
  /** Page opened on click; not clickable when absent. */
  href?: string
}

/** Bell + drawer shared by the workspace and the admin portal. */
export function NotificationsPanel({
  items,
  loading,
  error,
  readAtKey,
  description,
  emptyText,
}: {
  items: NotificationItem[]
  loading: boolean
  error?: string
  /** Separate per portal, so reading one never marks the other as read. */
  readAtKey: string
  description: string
  emptyText: string
}) {
  const router = useRouter()
  const [readAt, setReadAt] = useStoredState<string>(readAtKey, "")
  const [open, setOpen] = React.useState(false)
  const [filter, setFilter] = React.useState<"all" | "unread">("all")

  const sorted = [...items].sort((a, b) => b.at.localeCompare(a.at))
  const isUnread = (item: NotificationItem) => !readAt || item.at > readAt
  const unreadCount = sorted.filter(isUnread).length
  const shown = filter === "unread" ? sorted.filter(isUnread) : sorted

  const markAllRead = () => setReadAt(new Date().toISOString())

  const openItem = (item: NotificationItem) => {
    if (!item.href) return
    setOpen(false)
    router.push(item.href)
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
            <SheetTitle className="text-base font-semibold">Notifications</SheetTitle>
            <SheetDescription className="sr-only">
              {description}
            </SheetDescription>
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
                {value === "all" ? "All" : `Unread${unreadCount ? ` (${unreadCount})` : ""}`}
              </button>
            ))}
          </div>
          <Button variant="ghost" size="sm" disabled={!unreadCount} onClick={markAllRead}>
            <CheckCheck className="size-4" />
            Mark all as read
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
            <EmptyMessage title="Couldn't load notifications" text={error} />
          ) : shown.length === 0 ? (
            <EmptyMessage
              title={filter === "unread" ? "You're all caught up" : "No notifications yet"}
              text={filter === "unread" ? "New activity will show up here." : emptyText}
            />
          ) : (
            <ul>
              {shown.map((item) => {
                const Icon = item.icon
                const unread = isUnread(item)
                const content = (
                  <>
                    <span className="relative shrink-0">
                      <span
                        className={cn(
                          "flex size-10 items-center justify-center rounded-full",
                          item.tone
                        )}
                      >
                        <Icon className="size-4" />
                      </span>
                      {unread ? (
                        <span
                          className="absolute top-0 right-0 size-2.5 rounded-full bg-red-500 ring-2 ring-popover"
                          aria-label="Unread"
                        />
                      ) : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className={cn("truncate", unread ? "font-medium" : "text-foreground/80")}>
                          {item.title}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {formatRelative(item.at)}
                        </span>
                      </span>
                      <span className="mt-0.5 line-clamp-2 text-muted-foreground" lang="und">
                        {item.message}
                      </span>
                    </span>
                  </>
                )
                return (
                  <li key={item.id}>
                    {item.href ? (
                      <button
                        type="button"
                        onClick={() => openItem(item)}
                        className="flex w-full gap-3 px-5 py-4 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50"
                      >
                        {content}
                      </button>
                    ) : (
                      <div className="flex gap-3 px-5 py-4">{content}</div>
                    )}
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
