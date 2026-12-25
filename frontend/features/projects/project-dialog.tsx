"use client";

import { FormDialog, optionsFrom, peopleOptions, useDirectory } from "@/components/shared/kit";
import { api } from "@/lib/api/api-client";
import type { Project } from "@/lib/api/types";
import { PRIORITIES, PROJECT_STATUSES, optionsOf } from "@/lib/labels";
import { useAccess } from "@/lib/session";

/** Create or edit a project. */
export function ProjectDialog({ project, onClose, onSaved }: { project?: Project; onClose: () => void; onSaved?: (project: Project) => void }) {
  const people = useDirectory();
  const { employeeId } = useAccess();
  const all = peopleOptions(people);
  const members = [...all, ...(project?.members ?? []).filter((m) => !all.some((o) => o.value === m.id)).map((m) => ({ value: m.id, label: m.name }))];
  return (
    <FormDialog
      title={project ? "Edit project" : "New project"}
      wide
      fields={[
        { name: "name", label: "Name", required: true },
        { name: "code", label: "Code", required: true, half: true, hint: "Short, for example WEB. Task numbers start with it." },
        { name: "manager_id", label: "Manager", type: "select", required: true, half: true, options: optionsFrom(people, project?.manager) },
        { name: "member_ids", label: "Members", type: "multi", options: members },
        { name: "status", label: "Status", type: "select", required: true, half: true, options: optionsOf(project ? PROJECT_STATUSES : ["planning", "active", "on_hold"]) },
        { name: "priority", label: "Priority", type: "select", required: true, half: true, options: optionsOf(PRIORITIES) },
        { name: "start_date", label: "Start date", type: "date", half: true },
        { name: "due_date", label: "Due date", type: "date", half: true },
        { name: "description", label: "Description", type: "textarea" },
      ]}
      initial={
        project
          ? { ...project, manager_id: project.manager.id, member_ids: project.members.map((m) => m.id) }
          : { status: "planning", priority: "medium", manager_id: employeeId, member_ids: [] }
      }
      submitLabel={project ? "Save" : "Create project"}
      onSubmit={async (values) => {
        const saved = project ? await api.patch<Project>(`/projects/${project.id}`, values) : await api.post<Project>("/projects", values);
        onSaved?.(saved);
      }}
      onClose={onClose}
    />
  );
}
