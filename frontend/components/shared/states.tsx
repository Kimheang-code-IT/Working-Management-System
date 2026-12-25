import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";

/**
 * Consistent empty / error / loading states reused across the app (spec
 * §3.1, §5.6): every state explains the next action — no dead ends.
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-10 text-center",
        className,
      )}
      role="status"
    >
      {icon ? <div className="text-muted-foreground opacity-60">{icon}</div> : null}
      <h2 className="text-sm font-medium">{title}</h2>
      {description ? (
        <p className="max-w-sm text-sm text-muted-foreground">{description}</p>
      ) : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <div
      role="status"
      className="flex flex-col items-center justify-center gap-3 py-12 text-sm text-muted-foreground"
    >
      <Spinner className="size-6" />
      {label}
    </div>
  );
}

export function ErrorState({
  message,
  action,
}: {
  message: string;
  action?: ReactNode;
}) {
  return (
    <EmptyState
      icon={<span className="text-xl">⚠️</span>}
      title="Something went wrong"
      description={message}
      action={action}
    />
  );
}
