"use client";

import * as React from "react";

import { PageHeaderProvider } from "@/components/shared/page-header";
import { cn } from "@/lib/utils";

/**
 * Reusable page layout inside the app shell. Pure layout only — pages render
 * their own headings/actions when they need them (breadcrumbs live in the
 * global header).
 *
 * - `scroll="page"`  → content scrolls naturally (dashboard, reports)
 * - `scroll="fill"`  → content fills the height; pages put tables or their
 *                       own scroll containers inside (documents)
 * - `footer`         → rendered fixed under the content when required
 */

export type AppPageLayoutProps = {
  children: React.ReactNode;
  scroll?: "page" | "fill";
  contentClassName?: string;
  footer?: React.ReactNode;
};

export function AppPageLayout({
  children,
  scroll = "page",
  contentClassName,
  footer,
}: AppPageLayoutProps) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        className={cn(
          "min-h-0 min-w-0 flex-1 px-4 py-5 md:px-8 md:py-6",
          // Full-height pages: direct children stretch to the viewport height,
          // and grow beyond it when content is taller (no dead space below).
          scroll === "page"
            ? "flex flex-col overflow-y-auto [&>*]:min-h-full"
            : "flex flex-col overflow-hidden [&>*]:min-h-0 [&>*]:flex-1",
          contentClassName,
        )}
      >
        <PageHeaderProvider>{children}</PageHeaderProvider>
      </div>

      {footer ? (
        <div className="shrink-0 border-t px-4 py-2 md:px-6">{footer}</div>
      ) : null}
    </div>
  );
}
