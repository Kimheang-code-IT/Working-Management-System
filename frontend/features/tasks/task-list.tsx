"use client";

import * as React from "react";
import { KanbanSquare, List } from "lucide-react";

import { FilterSelect, ListToolbar, Status, optionsFrom, useList } from "@/components/shared/kit";
import { ListTable, StackedCell, type ListColumn } from "@/components/shared/list-table";
import { Button } from "@/components/ui/button";
import { OverdueBadge } from "@/features/projects/projects-page";
import { TaskBoard } from "@/features/tasks/task-board";
import { TaskActions, TaskDetailDialog } from "@/features/tasks/task-dialogs";
import type { Query } from "@/lib/api/api-client";
import type { Ref, Task } from "@/lib/api/types";
import { formatDay } from "@/lib/formatters";
import { PRIORITIES, TASK_STATUSES, optionsOf } from "@/lib/labels";
import { useText } from "@/lib/preferences";

/** Tasks as a list or a board over the same data. Used by My Tasks and by every project. */
export function TaskList({ fixed, assignees, showProject, openId, onOpen, children }: {
  fixed: Query;
  /** Offers an assignee filter. */
  assignees?: Ref[];
  showProject?: boolean;
  openId: string | null;
  onOpen: (id: string | null) => void;
  children?: React.ReactNode;
}) {
  const tx = useText();
  const [view, setView] = React.useState<"list" | "board">("list");
  const board = view === "board";
  const list = useList<Task>("/tasks", { sort: "due_date", fixed: board ? { ...fixed, status: undefined } : fixed, pageSize: board ? 200 : 50 });

  const columns: ListColumn<Task>[] = [
    { id: "title", header: "Task", sortable: true, className: "max-w-80", cell: (t) => <StackedCell primary={<span className="font-medium">{t.title}</span>} secondary={showProject ? `${t.code} · ${t.project.name}` : t.code} /> },
    ...(assignees ? [{ id: "assignee", header: "Assignee", sortable: true, className: "hidden md:table-cell", cell: (t: Task) => t.assignee?.name ?? <span className="text-muted-foreground">{tx("Unassigned")}</span> }] : []),
    { id: "status", header: "Status", sortable: true, cell: (t) => <Status value={t.status} /> },
    { id: "priority", header: "Priority", sortable: true, className: "hidden lg:table-cell", cell: (t) => <Status value={t.priority} /> },
    { id: "due_date", header: "Due date", sortable: true, className: "hidden sm:table-cell", cell: (t) => <span className="flex items-center gap-2 whitespace-nowrap">{formatDay(t.due_date)}{t.is_overdue ? <OverdueBadge /> : null}</span> },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ListToolbar list={list} placeholder="Search tasks">
        {board ? null : <FilterSelect label="Status" value={list.filters.status} options={optionsOf(TASK_STATUSES)} onChange={(v) => list.setFilter("status", v)} />}
        <FilterSelect label="Priority" value={list.filters.priority} options={optionsOf(PRIORITIES)} onChange={(v) => list.setFilter("priority", v)} />
        {assignees ? <FilterSelect label="Assignee" value={list.filters.assignee_id} options={optionsFrom(assignees)} onChange={(v) => list.setFilter("assignee_id", v)} /> : null}
        <div className="flex items-center gap-2">
          <div role="group" aria-label={tx("View")} className="flex rounded-2xl border p-0.5">
            {([["list", List, "List"], ["board", KanbanSquare, "Board"]] as const).map(([value, Icon, label]) => (
              <Button key={value} size="icon-sm" variant={view === value ? "secondary" : "ghost"} aria-pressed={view === value} aria-label={tx(label)} onClick={() => setView(value)}>
                <Icon className="size-4" />
              </Button>
            ))}
          </div>
          {children}
        </div>
      </ListToolbar>
      {board ? (
        <TaskBoard tasks={list.table.rows} total={list.total} loading={list.table.loading} error={list.table.error} showProject={showProject} onOpen={onOpen} />
      ) : (
        <ListTable
          {...list.table}
          columns={columns}
          rowKey={(t) => t.id}
          rowLabel={(t) => t.title}
          onRowClick={(t) => onOpen(t.id)}
          rowActions={(t) => <TaskActions task={t} onOpen={() => onOpen(t.id)} />}
          emptyTitle={list.filtered ? "No tasks match" : "No tasks yet"}
          emptyDescription={list.filtered ? "Try another search or filter." : "Tasks appear here when they are created."}
        />
      )}
      {openId ? <TaskDetailDialog key={openId} id={openId} onClose={() => onOpen(null)} /> : null}
    </div>
  );
}
