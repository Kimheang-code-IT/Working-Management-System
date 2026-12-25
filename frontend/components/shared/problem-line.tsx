"use client"

import * as React from "react"
import { usePathname } from "next/navigation"
import { CircleAlert, X } from "lucide-react"

import { clearProblem, getProblem, subscribeProblem } from "@/lib/problem"
import { cn } from "@/lib/utils"

/** What went wrong, as a line in the layout. Dialogs and sheets include it, so it is never hidden behind them. */
export function ProblemLine({ className }: { className?: string }) {
  const message = React.useSyncExternalStore(subscribeProblem, getProblem, () => null)
  if (!message) return null
  return (
    <div
      role="alert"
      data-slot="problem-line"
      className={cn(
        "sticky bottom-0 z-10 flex shrink-0 items-start gap-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200",
        className
      )}
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 break-words">{message}</span>
      <button type="button" aria-label="Dismiss" className="-m-1 rounded p-1 hover:bg-red-500/10" onClick={clearProblem}>
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  )
}

/** The line under the page header. Opening another page clears it. */
export function PageProblemLine() {
  const pathname = usePathname()
  React.useEffect(() => clearProblem, [pathname])
  return <ProblemLine className="static rounded-none px-4 md:px-8" />
}
