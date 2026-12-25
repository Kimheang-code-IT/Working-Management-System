"use client";

import * as React from "react";
import Link from "next/link";

import { Attachments } from "@/components/shared/attachments";
import { ConfirmDialog, Details, FilterSelect, FormDialog, RowMenu, Status } from "@/components/shared/kit";
import { ErrorState, LoadingState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { OverdueBadge } from "@/features/projects/projects-page";
import { api, useAction, useQuery } from "@/lib/api/api-client";
import type { Page, Project, Task } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { formatDateTime, formatDay } from "@/lib/formatters";
import { PRIORITIES, TASK_STATUSES, optionsOf } from "@/lib/labels";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

/** Create or edit a task. Only members of the project can be assigned. */
export function TaskDialog({ task, projectId, onClose }: { task?: Task; projectId?: string; onClose: () => void }) {
  const projects = useQuery<Page<Project>>("/projects", { page_size: 200, sort: "name" });
  const open = (projects.data?.items ?? []).filter((p) => p.id === (task?.project.id ?? projectId) || p.status !== "completed" && p.status !== "cancelled");
  const [chosen, setChosen] = React.useState(task?.project.id ?? projectId);
  const project = open.find((p) => p.id === chosen);
  const team = project ? [project.manager, ...project.members] : [];

  if (!chosen) {
    return (
      <FormDialog
        title="New task"
        description="Which project is it for?"
        fields={[{ name: "project_id", label: "Project", type: "select", required: true, options: open.map((p) => ({ value: p.id, label: p.name })) }]}
        submitLabel="Continue"
        onSubmit={async (values) => setChosen(values.project_id as string)}
        // Choosing a project leads to the next step instead of closing.
        onClose={() => setChosen((current) => {
          if (!current) onClose();
          return current;
        })}
      />
    );
  }
  return (
    <FormDialog
      key={chosen}
      title={task ? "Edit task" : "New task"}
      description={project?.name}
      fields={[
        { name: "title", label: "Title", required: true },
        { name: "assignee_id", label: "Assignee", type: "select", half: true, options: team.map((p) => ({ value: p.id, label: p.name })) },
        { name: "due_date", label: "Due date", type: "date", half: true },
        { name: "status", label: "Status", type: "select", required: true, half: true, options: optionsOf(TASK_STATUSES) },
        { name: "priority", label: "Priority", type: "select", required: true, half: true, options: optionsOf(PRIORITIES) },
        { name: "description", label: "Description", type: "textarea" },
      ]}
      initial={task ? { ...task, assignee_id: task.assignee?.id ?? null } : { status: "todo", priority: "medium" }}
      submitLabel={task ? "Save" : "Create task"}
      onSubmit={(values) => (task ? api.patch(`/tasks/${task.id}`, values) : api.post("/tasks", { ...values, project_id: chosen }))}
      onClose={onClose}
    />
  );
}

function DeleteTask({ id, onDeleted, onClose }: { id: string; onDeleted?: () => void; onClose: () => void }) {
  return (
    <ConfirmDialog
      title="Delete this task?"
      description="It is removed from the project for everyone. To keep a record, cancel it instead."
      confirmLabel="Delete task"
      onConfirm={async () => {
        await api.delete(`/tasks/${id}`);
        onDeleted?.();
      }}
      onClose={onClose}
    />
  );
}

/** "…" of a task in a list. */
export function TaskActions({ task, onOpen }: { task: Task; onOpen: () => void }) {
  const { can } = useAccess();
  const [dialog, setDialog] = React.useState<"edit" | "delete" | null>(null);
  return (
    <>
      <RowMenu
        label={task.title}
        items={[
          { label: "Open", onSelect: onOpen },
          { label: "Edit", hidden: !task.can_edit, onSelect: () => setDialog("edit") },
          { label: "Delete", destructive: true, hidden: !task.can_edit || !can("tasks.delete"), onSelect: () => setDialog("delete") },
        ]}
      />
      {dialog === "edit" ? <TaskDialog task={task} onClose={() => setDialog(null)} /> : null}
      {dialog === "delete" ? <DeleteTask id={task.id} onClose={() => setDialog(null)} /> : null}
    </>
  );
}

/** Everything about one task, opened from lists and the board. */
export function TaskDetailDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const tx = useText();
  const { can } = useAccess();
  const { data: task, error } = useQuery<Task>(`/tasks/${id}`);
  const { run, pending } = useAction();
  const [mode, setMode] = React.useState<"view" | "edit" | "delete">("view");

  if (task && mode === "edit") return <TaskDialog task={task} onClose={() => setMode("view")} />;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="pr-10 leading-snug">{task?.title ?? tx("Task")}</DialogTitle>
          <DialogDescription>
            {task ? (
              <>
                {task.code} · <Link href={ROUTES.project(task.project.id)} onClick={onClose}>{task.project.name}</Link>
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        {error ? <ErrorState message={error} /> : !task ? <LoadingState /> : (
          <>
            {task.can_move ? (
              <div>
                <FilterSelect
                  label="Status"
                  allLabel={null}
                  value={task.status}
                  options={optionsOf(TASK_STATUSES).filter((o) => task.can_edit || o.value !== "cancelled")}
                  onChange={(status) => !pending && status !== task.status && void run(() => api.patch(`/tasks/${id}`, { status }))}
                />
              </div>
            ) : null}
            <Details
              items={[
                ...(task.can_move ? [] : [["Status", <Status key="s" value={task.status} />] as [string, React.ReactNode]]),
                ["Priority", <Status key="p" value={task.priority} />],
                ["Assignee", task.assignee?.name],
                ["Due date", <span key="d" className="flex items-center gap-2">{formatDay(task.due_date)}{task.is_overdue ? <OverdueBadge /> : null}</span>],
                ["Completed", task.completed_at && formatDateTime(task.completed_at)],
              ]}
            />
            {task.description ? <p className="whitespace-pre-wrap">{task.description}</p> : null}
            <Attachments type="task" id={id} />
            {task.can_edit ? (
              <DialogFooter>
                {can("tasks.delete") ? (
                  <Button variant="destructive" onClick={() => setMode("delete")}>
                    {tx("Delete")}
                  </Button>
                ) : null}
                <Button variant="outline" onClick={() => setMode("edit")}>
                  {tx("Edit")}
                </Button>
              </DialogFooter>
            ) : null}
          </>
        )}
        {task && mode === "delete" ? (
          <DeleteTask id={id} onDeleted={onClose} onClose={() => setMode("view")} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
