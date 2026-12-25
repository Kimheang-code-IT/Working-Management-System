import * as React from "react";

import { lookForNews } from "@/lib/api/api-client";

/** Loads the open lists again every so often while the page is on screen. */
export function useLiveRefresh(seconds = 20): void {
  React.useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && lookForNews(), seconds * 1000);
    return () => clearInterval(timer);
  }, [seconds]);
}
