"use client"

import { useCallback, useSyncExternalStore } from "react"

/** Live media query result; false while rendering on the server. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (callback: () => void) => {
      const mql = window.matchMedia(query)
      mql.addEventListener("change", callback)
      return () => mql.removeEventListener("change", callback)
    },
    [query]
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false)
}

/** Phones: the sidebar becomes a sheet. */
export const useIsMobile = () => useMediaQuery("(max-width: 767px)")

/** Phones and tablets: the sidebar starts as icons to leave room for the page. */
export const useIsCompact = () => useMediaQuery("(max-width: 1023px)")
