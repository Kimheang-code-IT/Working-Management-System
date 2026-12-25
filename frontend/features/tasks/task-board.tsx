"use client";

import * as React from "react";

import { RowMenu, Status } from "@/components/shared/kit";
import { ErrorState, LoadingState } from "@/components/shared/states";
import { OverdueBadge } from "@/features/projects/projects-page";
import { api, useAction } from "@/lib/api/api-client";
import type { Task, TaskStatus } from "@/lib/api/types";
import { formatDay } from "@/lib/formatters";
import { labelOf } from "@/lib/labels";
import { useText } from "@/lib/preferences";
import { cn } from "@/lib/utils";

const COLUMNS: TaskStatus[] = ["todo", "in_progress", "in_review", "done"];

/** Kanban columns. Drag a card, or use its menu with the keyboard or on a phone. */
export function TaskBoard({ tasks, total, loading, error, showProject, onOpen }: { tasks: Task[]; total: number; loading: boolean; error?: string; showProject?: boolean; onOpen: (id: string) => void }) {
  const tx = useText();
  const { run } = useAction();
  const [dragged, setDragged] = React.useState<string | null>(null);
  const [over, setOver] = React.useState<TaskStatus | null>(null);
  // Where a card was just dropped, until the reloaded list says the same.
  const [moved, setMoved] = React.useState<Record<string, TaskStatus>>({});

  if (error) return <ErrorState message={error} />;
  if (loading) return <LoadingState />;
  const statusOf = (task: Task) => moved[task.id] ?? task.status;

  const move = async (id: string | null, status: TaskStatus) => {
    const task = tasks.find((t) => t.id === id);
    if (!task?.can_move || statusOf(task) === status) return;
    setMoved((current) => ({ ...current, [task.id]: status }));
    await run(() => api.patch(`/tasks/${task.id}`, { status }));
    setMoved(({ [task.id]: _done, ...rest }) => rest);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {total > tasks.length ? <p className="text-sm text-muted-foreground">{tx("The board shows the first 200 tasks. Use the filters to see others.")}</p> : null}
      <div className="grid min-h-0 flex-1 auto-cols-[minmax(15rem,1fr)] grid-flow-col gap-3 overflow-x-auto pb-1">
        {COLUMNS.map((status) => {
          const cards = tasks.filter((t) => statusOf(t) === status);
          return (
            <section
              key={status}
              aria-label={tx(labelOf(status))}
              onDragOver={(event) => {
                event.preventDefault();
                setOver(status);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(event) => {
                event.preventDefault();
                setOver(null);
                void move(dragged, status);
              }}
              className={cn("flex min-h-0 flex-col rounded-xl border bg-muted/40", over === status && dragged && "ring-2 ring-ring")}
            >
              <h3 className="flex items-center justify-between px-3 py-2.5 text-sm font-medium">
                <Status value={status} />
                <span className="text-xs text-muted-foreground tabular-nums">{cards.length}</span>
              </h3>
              <ul className="flex min-h-16 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
                {cards.map((task) => (
                  <li
                    key={task.id}
                    draggable={task.can_move}
                    onDragStart={() => setDragged(task.id)}
                    onDragEnd={() => setDragged(null)}
                    className={cn("rounded-xl border bg-background p-3 text-sm", task.can_move && "cursor-grab", dragged === task.id && "opacity-50")}
                  >
                    <div className="flex items-start gap-1">
                      <button type="button" className="min-w-0 flex-1 text-left font-medium outline-none hover:underline focus-visible:underline" onClick={() => onOpen(task.id)}>
                        {task.title}
                      </button>
                      {task.can_move ? (
                        <RowMenu
                          label={task.title}
                          items={COLUMNS.filter((s) => s !== status).map((s) => ({ label: labelOf(s), onSelect: () => void move(task.id, s) }))}
                        />
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{showProject ? `${task.code} · ${task.project.name}` : task.code}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <Status value={task.priority} />
                      {task.due_date ? <span className="text-muted-foreground">{formatDay(task.due_date)}</span> : null}
                      {task.is_overdue ? <OverdueBadge /> : null}
                    </div>
                    {task.assignee ? <p className="mt-2 truncate text-xs text-muted-foreground">{task.assignee.name}</p> : null}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
