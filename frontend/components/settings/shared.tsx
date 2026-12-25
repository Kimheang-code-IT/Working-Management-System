"use client";

import * as React from "react";
import { CircleAlert, Info, RotateCcw } from "lucide-react";

import { showProblem } from "@/lib/problem";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessageOf } from "@/lib/api/api-client";
import { usePreferences, useT } from "@/lib/preferences";
import type { PreferencesPatch } from "@/lib/preferences-schema";
import { cn } from "@/lib/utils";

/** Section heading at the top of the content panel. */
export function SectionHeader({ title, description, action }: { title: string; description?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h2 className="text-base font-medium">{title}</h2>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

/** A titled group of rows, separated by hairlines. */
export function SettingGroup({ title, children, className }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("flex flex-col", className)}>
      {title ? <h3 className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3> : null}
      <div className="divide-y rounded-lg border px-3">{children}</div>
    </section>
  );
}

/**
 * One setting: label + description on the left, the control on the right
 * (stacked on narrow screens). `htmlFor` ties the label to the control.
 */
export function SettingRow({
  label,
  description,
  htmlFor,
  children,
  badge,
  stack,
}: {
  label: React.ReactNode;
  description?: React.ReactNode;
  htmlFor?: string;
  children?: React.ReactNode;
  badge?: React.ReactNode;
  /** Always put the control under the label (wide controls). */
  stack?: boolean;
}) {
  const labelId = React.useId();
  return (
    <div className={cn("flex gap-3 py-3", stack ? "flex-col" : "flex-col sm:flex-row sm:items-center sm:justify-between")}>
      <div className="min-w-0 sm:max-w-[60%]">
        <div className="flex items-center gap-2">
          {htmlFor ? (
            <label htmlFor={htmlFor} id={labelId} className="text-sm font-medium">
              {label}
            </label>
          ) : (
            <span id={labelId} className="text-sm font-medium">
              {label}
            </span>
          )}
          {badge}
        </div>
        {description ? <div className="mt-0.5 text-xs text-muted-foreground">{description}</div> : null}
      </div>
      {children ? <div className={cn("flex shrink-0 items-center gap-2", stack && "w-full")}>{children}</div> : null}
    </div>
  );
}

/** Plain-language note for something that is not available (never a fake control). */
export function UnsupportedNote({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={cn("flex items-start gap-1.5 text-xs text-muted-foreground", className)}>
      <Info className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

export function SectionSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-4 w-72 max-w-full" />
      <div className="flex flex-col divide-y rounded-lg border px-3">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center justify-between gap-4 py-3">
            <div className="flex flex-col gap-1.5">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3 w-56 max-w-full" />
            </div>
            <Skeleton className="h-8 w-28" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function SectionError({ message, onRetry }: { message?: string | null; onRetry: () => void }) {
  const t = useT();
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4">
      <div className="flex items-center gap-2 text-sm font-medium">
        <CircleAlert className="size-4 text-destructive" aria-hidden />
        {t("settings.loadError")}
      </div>
      <p className="text-sm text-muted-foreground">
        {message ? `${message} ` : null}
        {t("settings.loadErrorHint")}
      </p>
      <Button size="sm" variant="outline" onClick={onRetry}>
        <RotateCcw className="size-4" aria-hidden />
        {t("common.retry")}
      </Button>
    </div>
  );
}

/**
 * Autosave for preference controls: optimistic update, and on failure a message while the
 * provider restores the saved value.
 */
export function useSavePreference() {
  const { update } = usePreferences();
  return React.useCallback(
    async (patch: PreferencesPatch) => {
      try {
        await update(patch);
        return true;
      } catch (error) {
        showProblem(errorMessageOf(error));
        return false;
      }
    },
    [update],
  );
}

/** Shows prefs loading/error states for sections that depend on preferences. */
export function PrefsGate({ children }: { children: React.ReactNode }) {
  const { status, error, reload } = usePreferences();
  if (status === "loading") return <SectionSkeleton />;
  if (status === "error") return <SectionError message={error} onRetry={reload} />;
  return <>{children}</>;
}
