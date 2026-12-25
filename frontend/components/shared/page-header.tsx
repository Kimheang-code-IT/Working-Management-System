import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Page title row used inside AppPageLayout: title and description on the
 * left, page actions (filters, date range, export, refresh) on the right.
 */
export type PageHeaderProps = {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
};

export function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-x-4 gap-y-3 pb-5", className)}>
      {/* A long description wraps beside the actions; they only drop below when space runs out. */}
      <div className="min-w-0 flex-1 basis-72">
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
