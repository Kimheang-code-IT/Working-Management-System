"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { Attachments } from "@/components/shared/attachments";
import { Details, FormDialog, RowMenu, Status, optionsFrom, useDirectory } from "@/components/shared/kit";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState, LoadingState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { MeetingActions } from "@/features/meetings/meeting-actions";
import { api, useAction, useQuery } from "@/lib/api/api-client";
import type { ActionItem, Meeting, Page, Project } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { formatDateTime, formatDay, formatTime } from "@/lib/formatters";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";
import { cn } from "@/lib/utils";

export function MeetingDetail({ id }: { id: string }) {
  const tx = useText();
  const router = useRouter();
  const { data: m, error } = useQuery<Meeting>(`/meetings/${id}`);
  if (error) return <AppPageLayout><ErrorState message={error} action={<Button variant="outline" onClick={() => router.push(ROUTES.meetings)}>{tx("Meetings")}</Button>} /></AppPageLayout>;
  if (!m) return <AppPageLayout><LoadingState /></AppPageLayout>;
  const text = (title: string, value: string | null) => value ? (
    <section>
      <h2 className="text-base font-medium">{tx(title)}</h2>
      <p className="mt-2 text-sm whitespace-pre-wrap">{value}</p>
    </section>
  ) : null;

  return (
    <AppPageLayout>
      <div className="flex max-w-3xl flex-col">
        <PageHeader
          title={m.title}
          status={<Status value={m.status} />}
          actions={<MeetingActions meeting={m} onDeleted={() => router.push(ROUTES.meetings)} />}
        />
        <div className="flex flex-col gap-8 pb-6">
          <Details
            items={[
              ["Time", `${formatDateTime(m.start_at)}–${formatTime(m.end_at)}`],
              ["Organizer", m.organizer.name],
              ["Participants", m.participants.map((p) => p.name).join(", ") || null],
              ["Location", m.location],
              ["Meeting link", m.url ? <a key="u" href={m.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{m.url}</a> : null],
              ["Project", m.project ? <Link key="p" href={ROUTES.project(m.project.id)} className="hover:underline">{m.project.name}</Link> : null],
            ]}
          />
          {text("Agenda", m.agenda)}
          {text("Minutes", m.minutes)}
          {text("Decisions", m.decisions)}
          <ActionItems meeting={m} />
          <Attachments type="meeting" id={id} />
        </div>
      </div>
    </AppPageLayout>
  );
}

function ActionItems({ meeting: m }: { meeting: Meeting }) {
  const tx = useText();
  const { can, employeeId } = useAccess();
  const { run, pending } = useAction();
  const people = useDirectory();
  const [editing, setEditing] = React.useState<ActionItem | "new" | null>(null);
  const [choosing, setChoosing] = React.useState<ActionItem | null>(null);
  const projects = useQuery<Page<Project>>(choosing ? "/projects" : null, { page_size: 200, sort: "name" });
  const item = editing === "new" ? null : editing;
  const convert = (a: ActionItem) => (m.project ? void run(() => api.post(`/action-items/${a.id}/convert-to-task`, {})) : setChoosing(a));
  return (
    <section>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-medium">{tx("Action items")}</h2>
        {m.can_edit && m.status !== "cancelled" ? <Button size="sm" variant="ghost" onClick={() => setEditing("new")}><Plus className="size-4" />{tx("Add")}</Button> : null}
      </div>
      {m.action_items.length ? null : <p className="mt-1 text-sm text-muted-foreground">{tx("No action items.")}</p>}
      <ul className="mt-1 divide-y">
        {m.action_items.map((a) => {
          const done = a.task ? a.task.status === "done" : a.is_done;
          return (
            <li key={a.id} className="flex items-center gap-3 py-2.5 text-sm">
              <Checkbox
                checked={done}
                disabled={pending || !!a.task || !(m.can_edit || a.assignee?.id === employeeId)}
                aria-label={`${tx("Done")}: ${a.title}`}
                onCheckedChange={(is_done) => void run(() => api.patch(`/action-items/${a.id}`, { is_done }))}
              />
              <span className="min-w-0 flex-1">
                <span className={cn("block", done && "text-muted-foreground line-through")}>{a.title}</span>
                <span className="block text-xs text-muted-foreground">{[a.assignee?.name, a.due_date && formatDay(a.due_date)].filter(Boolean).join(" · ")}</span>
              </span>
              {a.task ? <Link className="text-xs underline underline-offset-2" href={`${ROUTES.project(a.task.project_id)}?task=${a.task.id}`}>{a.task.code}</Link> : null}
              {m.can_edit && !a.task ? (
                <RowMenu
                  label={a.title}
                  items={[
                    { label: "Turn into a task", hidden: !can("tasks.create"), onSelect: () => convert(a) },
                    { label: "Edit", onSelect: () => setEditing(a) },
                    { label: "Delete", destructive: true, onSelect: () => void run(() => api.delete(`/action-items/${a.id}`)) },
                  ]}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
      {editing ? (
        <FormDialog
          title={item ? "Edit action item" : "New action item"}
          fields={[
            { name: "title", label: "What needs to be done", required: true },
            { name: "assignee_id", label: "Assignee", type: "select", half: true, options: optionsFrom(people, item?.assignee) },
            { name: "due_date", label: "Due date", type: "date", half: true },
          ]}
          initial={item ? { ...item, assignee_id: item.assignee?.id } : {}}
          onSubmit={(values) => (item ? api.patch(`/action-items/${item.id}`, values) : api.post(`/meetings/${m.id}/action-items`, values))}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {choosing ? (
        <FormDialog
          title="Turn into a task"
          description={choosing.title}
          fields={[{ name: "project_id", label: "Project", type: "select", required: true, options: optionsFrom(projects.data?.items) }]}
          submitLabel="Create task"
          onSubmit={(values) => api.post(`/action-items/${choosing.id}/convert-to-task`, values)}
          onClose={() => setChoosing(null)}
        />
      ) : null}
    </section>
  );
}
