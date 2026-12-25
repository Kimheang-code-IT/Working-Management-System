"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { ConfirmDialog, RowMenu } from "@/components/shared/kit";
import { Button } from "@/components/ui/button";
import { ProjectDialog } from "@/features/projects/project-dialog";
import { api, useAction } from "@/lib/api/api-client";
import type { Project } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

/** What can be done with a project: "…" in the list, or an Edit button and "…" on its own page. */
export function ProjectActions({ project, row, onDeleted }: { project: Project; row?: boolean; onDeleted?: () => void }) {
  const tx = useText();
  const router = useRouter();
  const { can } = useAccess();
  const { run } = useAction();
  const [dialog, setDialog] = React.useState<"edit" | "complete" | "archive" | "delete" | null>(null);
  const url = `/projects/${project.id}`;
  const close = () => setDialog(null);
  const closed = project.status === "completed" || project.status === "cancelled";
  const editable = project.can_edit && !project.archived_at;
  const setStatus = (status: string) => api.patch(url, { status });
  return (
    <>
      {editable && !row ? <Button variant="outline" onClick={() => setDialog("edit")}>{tx("Edit")}</Button> : null}
      <RowMenu
        label={project.name}
        items={[
          { label: "Open", hidden: !row, onSelect: () => router.push(ROUTES.project(project.id)) },
          { label: "Edit", hidden: !row || !editable, onSelect: () => setDialog("edit") },
          { label: "Complete project", hidden: !editable || closed, onSelect: () => setDialog("complete") },
          { label: "Reopen project", hidden: !editable || !closed, onSelect: () => void run(() => setStatus("active")) },
          { label: "Archive", hidden: !editable || !closed, onSelect: () => setDialog("archive") },
          { label: "Restore from archive", hidden: !project.can_edit || !project.archived_at, onSelect: () => void run(() => api.post(`${url}/unarchive`)) },
          { label: "Delete", destructive: true, hidden: !can("projects.delete"), onSelect: () => setDialog("delete") },
        ]}
      />
      {dialog === "edit" ? <ProjectDialog project={project} onClose={close} /> : null}
      {dialog === "complete" ? (
        <ConfirmDialog title="Complete this project?" description="All its tasks must be done or cancelled. You can reopen it later." confirmLabel="Complete project" destructive={false} onConfirm={() => setStatus("completed")} onClose={close} />
      ) : null}
      {dialog === "archive" ? (
        <ConfirmDialog title="Archive this project?" description="It leaves the project list and can't be changed until it is restored. Nothing is deleted." confirmLabel="Archive" destructive={false} onConfirm={() => api.post(`${url}/archive`)} onClose={close} />
      ) : null}
      {dialog === "delete" ? (
        <ConfirmDialog
          title="Delete this project?"
          description="Only a project without tasks, meetings and documents can be deleted. This can't be undone."
          confirmLabel="Delete project"
          onConfirm={async () => {
            await api.delete(url);
            onDeleted?.();
          }}
          onClose={close}
        />
      ) : null}
    </>
  );
}
