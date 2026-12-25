"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { useSettings } from "@/components/layout/settings";
import { ROUTES } from "@/lib/config/env";

/** Bookmarks and links to /settings?tab=… open the settings dialog over the Dashboard. */
export function OpenSettings() {
  const router = useRouter();
  const tab = useSearchParams().get("tab") ?? undefined;
  const { openSettings } = useSettings();
  React.useEffect(() => {
    openSettings(tab);
    router.replace(ROUTES.dashboard);
  }, [openSettings, router, tab]);
  return null;
}
