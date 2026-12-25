"use client"

import * as React from "react"
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Download,
  ListFilter,
  RotateCw,
  Search,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/**
 * Reusable list table + header toolbar pieces, shared by Documents,
 * Requests, Audit, API keys, Members and Rules.
 *
 * Plain-table by design (no table library): columns are `{id, header, cell}`
 * objects; every extra (selection, sortable headers, row click, right-click
 * menu, quick actions on hover, "Show more") is opt-in through props.
 */

export type ListColumn<T> = {
  id: string
  header: string
  cell: (row: T) => React.ReactNode
  align?: "left" | "right"
  /** Applied to the header and every cell (widths, `hidden md:table-cell`…). */
  className?: string
  /** Columns that can't be hidden from the View menu. */
  required?: boolean
  /** Header becomes a sort button (sorting itself is done by the caller). */
  sortable?: boolean
}

export type ListTone = "success" | "danger" | "info" | "warning" | "neutral"

export type SortState = { id: string; direction: "asc" | "desc" }

const TONE: Record<ListTone, { dot: string; text: string }> = {
  success: { dot: "bg-emerald-500", text: "text-emerald-800 dark:text-emerald-400" },
  danger: { dot: "bg-red-500", text: "text-red-700 dark:text-red-400" },
  info: { dot: "bg-blue-500", text: "text-blue-700 dark:text-blue-400" },
  warning: { dot: "bg-amber-500", text: "text-amber-800 dark:text-amber-400" },
  neutral: { dot: "bg-muted-foreground", text: "text-muted-foreground" },
}

/** Coloured dot + label. `colorText` tints the label too (Requests status). */
export function StatusDot({
  tone,
  children,
  colorText = false,
}: {
  tone: ListTone
  children: React.ReactNode
  colorText?: boolean
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 whitespace-nowrap",
        colorText ? TONE[tone].text : "text-foreground"
      )}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", TONE[tone].dot)} />
      {children}
    </span>
  )
}

/** Two-line cell: primary text with a muted caption under it. */
export function StackedCell({
  primary,
  secondary,
}: {
  primary: React.ReactNode
  secondary?: React.ReactNode
}) {
  return (
    <span className="block min-w-0">
      <span className="block truncate">{primary}</span>
      {secondary ? (
        <span className="block truncate text-xs text-muted-foreground">{secondary}</span>
      ) : null}
    </span>
  )
}

const logTimeFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
  timeZone: "UTC",
})

/** "Dec 22, 01:45:03" — UTC so server and client render the same text. */
export function formatLogTime(iso: string): string {
  return logTimeFormat.format(new Date(iso))
}

// ── Date range ────────────────────────────────────────────────────────────

export const RANGE_OPTIONS = [
  { value: "1", label: "Last 24 hours" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "all", label: "All time" },
] as const

export type LogRange = (typeof RANGE_OPTIONS)[number]["value"]

export function inRange(iso: string, range: LogRange, nowMs = Date.now()): boolean {
  if (range === "all") return true
  return new Date(iso).getTime() >= nowMs - Number(range) * 24 * 60 * 60 * 1000
}

export function RangeMenu({
  value,
  onChange,
}: {
  value: LogRange
  onChange: (value: LogRange) => void
}) {
  const label = RANGE_OPTIONS.find((option) => option.value === value)?.label
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" aria-label="Date range" />}>
        <CalendarDays className="size-4" />
        {label}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => onChange(next as LogRange)}
        >
          {RANGE_OPTIONS.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// ── View (column visibility) ─────────────────────────────────────────────

export function ViewMenu<T>({
  columns,
  hidden,
  onHiddenChange,
}: {
  columns: ListColumn<T>[]
  hidden: Set<string>
  onHiddenChange: (hidden: Set<string>) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" aria-label="View options" />}>
        <ListFilter className="size-4" />
        View
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Columns</DropdownMenuLabel>
          {columns
            .filter((column) => column.header)
            .map((column) => (
              <DropdownMenuCheckboxItem
                key={column.id}
                disabled={column.required}
                checked={!hidden.has(column.id)}
                onCheckedChange={(checked) => {
                  const next = new Set(hidden)
                  if (checked) next.delete(column.id)
                  else next.add(column.id)
                  onHiddenChange(next)
                }}
              >
                {column.header}
              </DropdownMenuCheckboxItem>
            ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// ── Small header controls ────────────────────────────────────────────────

export function LogSearch({
  value,
  onChange,
  placeholder,
  inputRef,
  className,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  className?: string
  inputRef?: React.Ref<HTMLInputElement>
}) {
  return (
    <div className={cn("relative w-full sm:w-64", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={inputRef}
        type="search"
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="pl-9"
      />
    </div>
  )
}

export function ExportButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="outline" onClick={onClick}>
      <Download className="size-4" />
      Export
    </Button>
  )
}

export function RefreshButton({
  onClick,
  spinning,
  label,
}: {
  onClick: () => void
  spinning?: boolean
  label: string
}) {
  return (
    <Button variant="outline" size="icon" aria-label={label} onClick={onClick}>
      <RotateCw className={cn("size-4", spinning && "animate-spin")} />
    </Button>
  )
}

// ── Table ────────────────────────────────────────────────────────────────

const DEFAULT_PAGE_SIZE = 50

/** Clicks on these inside a row don't trigger `onRowClick`. */
const INTERACTIVE = "a,button,input,label,select,textarea,[role=checkbox],[role=menuitem],[data-row-ignore]"

export type ListTableProps<T> = {
  columns: ListColumn<T>[]
  rows: T[]
  rowKey: (row: T) => string
  hidden?: Set<string>
  loading?: boolean
  error?: string | null
  onRetry?: () => void
  errorTitle?: string
  emptyTitle: string
  emptyDescription?: string
  /** Custom empty state (replaces title/description). */
  empty?: React.ReactNode
  /** raised: rows on a white inner card (logs) · flat: rows share the grey card. */
  variant?: "raised" | "flat"
  /** comfortable: 72px rows (logs) · compact: 52px rows (file lists). */
  density?: "comfortable" | "compact"
  /** Extra classes per row, e.g. dimming revoked items. */
  rowClassName?: (row: T) => string | undefined
  /** Accessible name for a row (selection checkbox, keyboard). */
  rowLabel?: (row: T) => string
  /** Row selection with a checkbox column and a select-all header box. */
  selected?: ReadonlySet<string>
  onSelectedChange?: (next: Set<string>) => void
  /** Sortable headers. */
  sort?: SortState
  onSortChange?: (next: SortState) => void
  /** Click / Enter on a row (ignored when the click hits a button or link). */
  onRowClick?: (row: T) => void
  /** Right-click menu content for a row (ContextMenuItem elements). */
  rowContextMenu?: (row: T) => React.ReactNode
  /** Icon buttons shown on the right of a row while it's hovered or focused. */
  rowActions?: (row: T) => React.ReactNode
  /** Client-side "Show more" step; `false` when the caller paginates. */
  pageSize?: number | false
  /** Rendered under the table inside the card (e.g. a pager). */
  footer?: React.ReactNode
}

export function ListTable<T>({
  columns,
  rows,
  rowKey,
  hidden,
  loading,
  error,
  onRetry,
  errorTitle = "Couldn't load this list",
  emptyTitle,
  emptyDescription,
  empty,
  variant = "raised",
  density = "comfortable",
  rowClassName,
  rowLabel,
  selected,
  onSelectedChange,
  sort,
  onSortChange,
  onRowClick,
  rowContextMenu,
  rowActions,
  pageSize = DEFAULT_PAGE_SIZE,
  footer,
}: ListTableProps<T>) {
  const step = pageSize === false ? Number.POSITIVE_INFINITY : pageSize
  // Reset "Show more" whenever the rows change (render-time reset).
  const [limit, setLimit] = React.useState(step)
  const [limitRows, setLimitRows] = React.useState(rows)
  if (limitRows !== rows) {
    setLimitRows(rows)
    setLimit(step)
  }

  const selectable = Boolean(selected && onSelectedChange)
  const visible = columns.filter((column) => !hidden?.has(column.id))
  const colCount = visible.length + (selectable ? 1 : 0)
  const rowHeight = density === "compact" ? "h-[52px]" : "h-[72px]"
  const shown = rows.slice(0, limit)

  const shownKeys = shown.map(rowKey)
  const selectedShown = selectable ? shownKeys.filter((key) => selected!.has(key)).length : 0
  const allSelected = selectedShown > 0 && selectedShown === shownKeys.length

  const toggle = (key: string, on: boolean) => {
    const next = new Set(selected)
    if (on) next.add(key)
    else next.delete(key)
    onSelectedChange?.(next)
  }

  const cellPad = (column: ListColumn<T>) =>
    cn(
      "px-4 first:pl-5 last:pr-5",
      column.align === "right" && "text-right",
      column.className
    )

  const header = (column: ListColumn<T>) => {
    if (!column.sortable || !onSortChange || !column.header) return column.header
    const active = sort?.id === column.id
    const Icon = active && sort?.direction === "desc" ? ArrowDown : ArrowUp
    return (
      <button
        type="button"
        onClick={() =>
          onSortChange({
            id: column.id,
            direction: active && sort?.direction === "asc" ? "desc" : "asc",
          })
        }
        className={cn(
          "-mx-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-1 outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
          active && "text-foreground"
        )}
      >
        {column.header}
        <Icon className={cn("size-3.5", !active && "opacity-0")} />
      </button>
    )
  }

  const renderRow = (row: T) => {
    const key = rowKey(row)
    const isSelected = selectable && selected!.has(key)
    const label = rowLabel?.(row) ?? key
    const cells = (
      <>
        {selectable ? (
          <td className={cn("w-10 pr-0 pl-5", rowHeight)}>
            <Checkbox
              checked={isSelected}
              onCheckedChange={(checked) => toggle(key, checked === true)}
              aria-label={`Select ${label}`}
            />
          </td>
        ) : null}
        {visible.map((column, index) => (
          <td key={column.id} className={cn(cellPad(column), rowHeight, "py-2 align-middle")}>
            {rowActions && index === visible.length - 1 ? (
              <div className="relative flex items-center justify-end">
                <div
                  data-row-ignore
                  className="pointer-events-none absolute right-full mr-1 flex items-center gap-0.5 rounded-lg opacity-0 transition-opacity max-md:hidden group-hover/row:pointer-events-auto group-hover/row:opacity-100 group-focus-within/row:pointer-events-auto group-focus-within/row:opacity-100"
                >
                  {rowActions(row)}
                </div>
                {column.cell(row)}
              </div>
            ) : (
              column.cell(row)
            )}
          </td>
        ))}
      </>
    )

    const rowProps = {
      "aria-selected": selectable ? isSelected : undefined,
      tabIndex: onRowClick ? 0 : undefined,
      className: cn(
        "group/row outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/50",
        onRowClick && "cursor-pointer",
        isSelected && "bg-primary/5 hover:bg-primary/10",
        rowClassName?.(row)
      ),
      onClick: onRowClick
        ? (event: React.MouseEvent) => {
            if ((event.target as HTMLElement).closest(INTERACTIVE)) return
            // Shift/Ctrl-click selects instead of opening (Drive-like).
            if (selectable && (event.metaKey || event.ctrlKey || event.shiftKey)) {
              toggle(key, !isSelected)
              return
            }
            onRowClick(row)
          }
        : undefined,
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.target !== event.currentTarget) return
        if (event.key === "Enter" && onRowClick) {
          event.preventDefault()
          onRowClick(row)
        } else if (event.key === " " && selectable) {
          event.preventDefault()
          toggle(key, !isSelected)
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault()
          const sibling =
            event.key === "ArrowDown"
              ? event.currentTarget.nextElementSibling
              : event.currentTarget.previousElementSibling
          ;(sibling as HTMLElement | null)?.focus()
        }
      },
    }

    if (!rowContextMenu) {
      return (
        <tr key={key} {...rowProps}>
          {cells}
        </tr>
      )
    }
    return (
      <ContextMenu key={key}>
        <ContextMenuTrigger render={<tr {...rowProps} />}>{cells}</ContextMenuTrigger>
        <ContextMenuContent className="w-56">{rowContextMenu(row)}</ContextMenuContent>
      </ContextMenu>
    )
  }

  let body: React.ReactNode
  if (loading && rows.length === 0) {
    body = Array.from({ length: 6 }, (_, index) => (
      <tr key={index}>
        {selectable ? <td className={cn("w-10 pl-5", rowHeight)} /> : null}
        {visible.map((column) => (
          <td key={column.id} className={cn(cellPad(column), rowHeight)}>
            <Skeleton className="h-4 w-full max-w-32" />
          </td>
        ))}
      </tr>
    ))
  } else if (error || rows.length === 0) {
    body = (
      <tr>
        <td colSpan={colCount} className="px-5 py-16 text-center">
          {!error && empty ? (
            empty
          ) : (
            <>
              <p className="text-sm font-medium">{error ? errorTitle : emptyTitle}</p>
              <p className="mt-1 text-sm text-muted-foreground">{error ?? emptyDescription}</p>
              {error && onRetry ? (
                <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
                  Try again
                </Button>
              ) : null}
            </>
          )}
        </td>
      </tr>
    )
  } else {
    body = shown.map(renderRow)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-muted/40">
      {/* Focusable so keyboard users can scroll it sideways. */}
      <div
        role="group"
        aria-label="Scrollable table"
        tabIndex={0}
        className="min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead
            className={cn(
              "sticky top-0 z-10",
              "bg-muted"
            )}
          >
            <tr>
              {selectable ? (
                <th scope="col" className="h-11 w-10 pr-0 pl-5 text-left">
                  <Checkbox
                    checked={allSelected}
                    indeterminate={selectedShown > 0 && !allSelected}
                    disabled={shownKeys.length === 0}
                    onCheckedChange={(checked) => {
                      const next = new Set(selected)
                      for (const key of shownKeys) {
                        if (checked) next.add(key)
                        else next.delete(key)
                      }
                      onSelectedChange?.(next)
                    }}
                    aria-label="Select all rows"
                  />
                </th>
              ) : null}
              {visible.map((column) => (
                <th
                  key={column.id}
                  scope="col"
                  aria-sort={
                    sort?.id === column.id
                      ? sort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : undefined
                  }
                  className={cn(
                    "text-left",
                    cellPad(column),
                    "h-11 font-normal whitespace-nowrap text-muted-foreground"
                  )}
                >
                  {column.header ? header(column) : <span className="sr-only">Actions</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody
            className={cn(
              "[&>tr:last-child>td]:border-b-0",
              variant === "raised"
                ? "bg-background [&>tr>td]:border-b"
                : "[&>tr>td]:border-b [&>tr>td]:border-border/60"
            )}
          >
            {body}
          </tbody>
        </table>
        {rows.length > limit ? (
          <div className="flex justify-center border-t bg-background p-3">
            <Button variant="ghost" size="sm" onClick={() => setLimit((n) => n + step)}>
              Show more ({rows.length - limit} remaining)
            </Button>
          </div>
        ) : null}
      </div>
      {footer}
    </div>
  )
}

/** Simple "1–50 of 120 · ‹ ›" pager for server-paginated lists. */
export function ListPager({
  page,
  pageSize,
  total,
  onPageChange,
}: {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (total <= pageSize) return null
  const from = (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)
  return (
    <div className="flex items-center justify-end gap-3 border-t bg-background px-5 py-2 text-sm text-muted-foreground">
      <span className="tabular-nums">
        {from}–{to} of {total}
      </span>
      <div className="flex gap-1">
        <Button
          variant="ghost"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={page >= pages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  )
}

// Back-compat names used by the Logs pages.
export { ListTable as LogTable }
export type { ListColumn as LogColumn, ListTone as LogTone }
