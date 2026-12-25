"use client"

import { useEffect, useState } from "react"

/** Downloads code for likely next steps once the page is quiet; never on "save data". */
export function useIdlePreload(load: () => Promise<unknown>): void {
  useEffect(() => {
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } }
    if (connection?.saveData) return
    const run = () => void load().catch(() => {})
    if (!("requestIdleCallback" in window)) {
      const timer = setTimeout(run, 2000)
      return () => clearTimeout(timer)
    }
    const id = requestIdleCallback(run, { timeout: 5000 })
    return () => cancelIdleCallback(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount
  }, [])
}

/** True from the first time `open` is true, so a closing dialog can finish its animation. */
export function useOpenedOnce(open: boolean): boolean {
  const [opened, setOpened] = useState(open)
  if (open && !opened) setOpened(true)
  return opened || open
}
