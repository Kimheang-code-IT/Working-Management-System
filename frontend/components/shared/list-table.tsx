"use client"

import * as React from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import {
  ArrowDown,
  ArrowUp,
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { formatCount } from "@/lib/formatters"
import { useText } from "@/lib/preferences"
import { cn } from "@/lib/utils"

/**
 * Reusable list table + header toolbar pieces, shared by every module.
 *
 * Plain-table by design (no table library): columns are `{id, header, cell}`
 * objects; every extra (selection, sortable headers, row click, right-click
 * menu, actions column) is opt-in through props.
 *
 * There are no pages to click through. The table scrolls inside the space the
 * page gives it, asks for more records near the end (`onLoadMore`), and draws
 * only the rows around the visible part of long lists.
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
  const tx = useText()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" aria-label="View options" />}>
        <ListFilter className="size-4" />
        {tx("View")}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{tx("Columns")}</DropdownMenuLabel>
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
                {tx(column.header)}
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
    <div data-list-search className={cn("relative w-full sm:w-64", className)}>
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

/** Longer lists only draw the rows on screen and a few around them. */
const DRAW_ALL_UP_TO = 100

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
  /** Adds an "Actions" column at the end, usually with a RowMenu ("…"). */
  rowActions?: (row: T) => React.ReactNode
} & Partial<ListProgress> & {
  /** Rows of an earlier search or order, shown until the new ones arrive. */
  stale?: boolean
  /** Scrolls back to the top when it changes. */
  listKey?: string | null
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
  total,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  stale = false,
  listKey,
}: ListTableProps<T>) {
  const tx = useText()
  const scroller = React.useRef<HTMLDivElement>(null)
  const tableRef = React.useRef<HTMLTableElement>(null)
  const selectable = Boolean(selected && onSelectedChange)
  const visible = columns.filter((column) => !hidden?.has(column.id))
  const colCount = visible.length + (selectable ? 1 : 0) + (rowActions ? 1 : 0)
  const rowHeight = density === "compact" ? "h-[52px]" : "h-[72px]"
  const windowed = rows.length > DRAW_ALL_UP_TO

  React.useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0
  }, [listKey])

  // Column widths follow the rows that are drawn, so they would jump while scrolling: keep the first ones.
  const columnIds = visible.map((column) => column.id).join()
  React.useLayoutEffect(() => {
    const [box, table] = [scroller.current, tableRef.current]
    if (!windowed || !box || !table) return
    const heads = [...table.querySelectorAll<HTMLElement>("thead th")]
    const release = () => {
      table.style.tableLayout = table.style.minWidth = ""
      for (const head of heads) head.style.width = ""
    }
    let width = 0
    const observer = new ResizeObserver(() => {
      if (box.clientWidth === width) return
      width = box.clientWidth
      release()
      const [full, sizes] = [table.offsetWidth, heads.map((head) => head.offsetWidth)]
      heads.forEach((head, i) => (head.style.width = sizes[i] ? `${sizes[i]}px` : ""))
      // Wider than the screen: stays wide and scrolls sideways.
      table.style.minWidth = full > width ? `${full}px` : ""
      table.style.tableLayout = "fixed"
    })
    observer.observe(box)
    return () => {
      observer.disconnect()
      release()
    }
  }, [windowed, columnIds, listKey])

  const selectedShown = selectable ? rows.reduce((n, row) => n + (selected!.has(rowKey(row)) ? 1 : 0), 0) : 0
  const allSelected = selectedShown > 0 && selectedShown === rows.length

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
    if (!column.sortable || !onSortChange || !column.header) return tx(column.header)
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
        {tx(column.header)}
        <Icon className={cn("size-3.5", !active && "opacity-0")} />
      </button>
    )
  }

  const renderRow = (row: T, index: number, measure?: (node: HTMLElement | null) => void) => {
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
        {visible.map((column) => (
          <td key={column.id} className={cn(cellPad(column), rowHeight, "py-2 align-middle")}>
            {column.cell(row)}
          </td>
        ))}
        {rowActions ? (
          <td data-row-ignore className={cn("w-20 pr-5 pl-2 text-right max-sm:sticky max-sm:right-0 max-sm:w-12 max-sm:bg-background max-sm:pr-2", rowHeight)}>
            {rowActions(row)}
          </td>
        ) : null}
      </>
    )

    const rowProps = {
      ref: measure,
      "data-index": index,
      // The header is row 1.
      "aria-rowindex": index + 2,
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
            const target = event.target as HTMLElement
            // React also passes on clicks in dialogs and menus opened from the row.
            if (!event.currentTarget.contains(target) || target.closest(INTERACTIVE)) return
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
        {rowActions ? <td className={rowHeight} /> : null}
      </tr>
    ))
  } else if (rows.length === 0) {
    body = (
      <tr>
        <td colSpan={colCount} className="px-5 py-16 text-center">
          {!error && empty ? (
            empty
          ) : (
            <>
              <p className="text-sm font-medium">{tx(error ? errorTitle : emptyTitle)}</p>
              <p className="mt-1 text-sm text-muted-foreground">{tx(error ?? emptyDescription)}</p>
              {error && onRetry ? (
                <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
                  {tx("Try again")}
                </Button>
              ) : null}
            </>
          )}
        </td>
      </tr>
    )
  } else {
    body = windowed ? (
      <WindowedRows rows={rows} rowKey={rowKey} rowHeight={density === "compact" ? 53 : 73} colCount={colCount} scroller={scroller} renderRow={renderRow} />
    ) : (
      rows.map((row, index) => renderRow(row, index))
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-muted/40">
      {/* Focusable so keyboard users can scroll it sideways. */}
      <div
        ref={scroller}
        data-list-scroll
        role="group"
        aria-label="Scrollable table"
        aria-busy={loading || stale || loadingMore}
        tabIndex={0}
        className="relative min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <table ref={tableRef} aria-rowcount={(total ?? rows.length) + 1} className={cn("w-full border-separate border-spacing-0 text-sm", stale && "opacity-60")}>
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
                    disabled={rows.length === 0}
                    onCheckedChange={(checked) => {
                      const next = new Set(selected)
                      for (const key of rows.map(rowKey)) {
                        if (checked) next.add(key)
                        else next.delete(key)
                      }
                      onSelectedChange?.(next)
                    }}
                    aria-label={tx("Select all loaded rows")}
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
                    column.align !== "right" && "text-left",
                    cellPad(column),
                    "h-11 font-normal whitespace-nowrap text-muted-foreground"
                  )}
                >
                  {header(column)}
                </th>
              ))}
              {rowActions ? (
                <th scope="col" className="h-11 w-20 pr-5 pl-2 text-right font-normal whitespace-nowrap text-muted-foreground max-sm:sticky max-sm:right-0 max-sm:w-12 max-sm:bg-muted">
                  <span className="max-sm:sr-only">{tx("Actions")}</span>
                </th>
              ) : null}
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
        {onLoadMore ? <LoadMore rows={rows} active={hasMore && !loadingMore && !error} onLoadMore={onLoadMore} /> : null}
      </div>
      <ListFooter rows={rows} total={total ?? rows.length} hasMore={hasMore} loadingMore={loadingMore || stale} error={error} onRetry={onRetry} />
    </div>
  )
}

// ── Long lists ───────────────────────────────────────────────────────────

type RenderRow<T> = (row: T, index: number, measure?: (node: HTMLElement | null) => void) => React.ReactNode

/** Skipped while scrolling: only a change of the table itself gives a new `render`. */
const DrawnRow = React.memo(function DrawnRow({ row, index, measure, render }: {
  row: unknown
  index: number
  measure: (node: HTMLElement | null) => void
  render: RenderRow<never>
}) {
  return render(row as never, index, measure)
})

/** The rows around the visible part, with empty space in place of the others. Keeps scrolling out of the table's state. */
function WindowedRows<T>({ rows, rowKey, rowHeight, colCount, scroller, renderRow }: {
  rows: T[]
  rowKey: (row: T) => string
  rowHeight: number
  colCount: number
  scroller: React.RefObject<HTMLDivElement | null>
  renderRow: RenderRow<T>
}) {
  // eslint-disable-next-line react-hooks/incompatible-library -- DrawnRow only gets measureElement, which never changes
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    getItemKey: (index) => rowKey(rows[index]),
    overscan: 10,
  })
  const drawn = virtualizer.getVirtualItems()
  const space = (height: number) =>
    height > 0 ? <tr aria-hidden><td colSpan={colCount} className="border-0! p-0" style={{ height }} /></tr> : null
  return (
    <>
      {space(drawn[0]?.start ?? 0)}
      {drawn.map((item) => (
        <DrawnRow key={item.key} row={rows[item.index]} index={item.index} measure={virtualizer.measureElement} render={renderRow} />
      ))}
      {space(virtualizer.getTotalSize() - (drawn.at(-1)?.end ?? 0))}
    </>
  )
}

// ── Loading more ─────────────────────────────────────────────────────────

/** How far a list is loaded. `useList` provides all of it in `list.table`. */
export type ListProgress = {
  /** All matching records; without it the rows are all there is. */
  total: number
  hasMore: boolean
  loadingMore: boolean
  onLoadMore: () => void
}

/** Goes at the end of a scrolling element marked `data-list-scroll` and asks for more shortly before it is reached. */
export function LoadMore({ rows, active, onLoadMore }: { rows: unknown[]; active: boolean; onLoadMore: () => void }) {
  const end = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (!active || !end.current) return
    // Set up again for every batch: when that didn't fill the space, the next one follows.
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && onLoadMore(), {
      root: end.current.closest("[data-list-scroll]"),
      rootMargin: "0px 0px 600px 0px",
    })
    observer.observe(end.current)
    return () => observer.disconnect()
  }, [rows, active, onLoadMore])
  return <div ref={end} aria-hidden className="h-px" />
}

/** Always visible under a list: how many records are loaded, and what is happening. */
export function ListFooter({ rows, total, hasMore, loadingMore, error, onRetry }: {
  rows: unknown[]
  total: number
  hasMore: boolean
  loadingMore: boolean
  error?: string | null
  onRetry?: () => void
}) {
  const tx = useText()
  if (!rows.length) return null
  return (
    <div className="flex min-h-10 items-center justify-between gap-3 border-t bg-background px-5 py-1 text-sm text-muted-foreground">
      <span className="whitespace-nowrap tabular-nums">
        {formatCount(rows.length)} {tx("of")} {formatCount(total)} {tx(total === 1 ? "record" : "records")}
      </span>
      <span role="status" className="flex min-w-0 items-center gap-2">
        {error ? (
          <>
            <span className="truncate text-destructive" title={tx(error)}>{tx(error)}</span>
            {onRetry ? <Button variant="outline" size="sm" onClick={onRetry}>{tx("Try again")}</Button> : null}
          </>
        ) : loadingMore ? (
          <>
            <Spinner aria-hidden className="size-4" />
            {tx("Loading…")}
          </>
        ) : hasMore ? null : (
          tx("End of list")
        )}
      </span>
    </div>
  )
}
