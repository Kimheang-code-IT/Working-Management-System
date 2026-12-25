"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { FilterSelect, ListToolbar, ProgressBar, Status, useDirectory, optionsFrom, useList } from "@/components/shared/kit";
import { ListTable, StackedCell, type ListColumn } from "@/components/shared/list-table";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProjectActions } from "@/features/projects/project-actions";
import { ProjectDialog } from "@/features/projects/project-dialog";
import type { Project } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { formatDay } from "@/lib/formatters";
import { PRIORITIES, PROJECT_STATUSES, optionsOf } from "@/lib/labels";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

export function OverdueBadge() {
  const tx = useText();
  return <Badge variant="destructive">{tx("Overdue")}</Badge>;
}

export function ProjectsPage() {
  const tx = useText();
  const router = useRouter();
  const { can } = useAccess();
  const list = useList<Project>("/projects", { sort: "name" });
  const people = useDirectory();
  const [creating, setCreating] = React.useState(false);

  const columns: ListColumn<Project>[] = [
    { id: "name", header: "Project", sortable: true, className: "max-w-72", cell: (p) => <StackedCell primary={<span className="font-medium">{p.name}</span>} secondary={p.code} /> },
    { id: "manager", header: "Manager", sortable: true, className: "hidden lg:table-cell", cell: (p) => p.manager.name },
    { id: "status", header: "Status", sortable: true, cell: (p) => <Status value={p.status} /> },
    { id: "priority", header: "Priority", sortable: true, className: "hidden xl:table-cell", cell: (p) => <Status value={p.priority} /> },
    { id: "progress", header: "Progress", sortable: true, className: "hidden md:table-cell", cell: (p) => <ProgressBar value={p.progress} label={`${p.name}: ${tx("Progress")}`} /> },
    {
      id: "due_date", header: "Due date", sortable: true, className: "hidden sm:table-cell",
      cell: (p) => (
        <span className="flex items-center gap-2 whitespace-nowrap">
          {formatDay(p.due_date)}
          {p.is_overdue ? <OverdueBadge /> : null}
        </span>
      ),
    },
  ];

  return (
    <AppPageLayout scroll="fill">
      <div className="flex flex-col">
        <PageHeader
          title="All Projects"
          actions={
            can("projects.create") ? (
              <Button onClick={() => setCreating(true)}>
                <Plus className="size-4" />
                {tx("New project")}
              </Button>
            ) : null
          }
        />
        <ListToolbar list={list} placeholder="Search projects">
          <FilterSelect label="Status" value={list.filters.status} options={optionsOf(PROJECT_STATUSES)} onChange={(v) => list.setFilter("status", v)} />
          <FilterSelect label="Priority" value={list.filters.priority} options={optionsOf(PRIORITIES)} onChange={(v) => list.setFilter("priority", v)} />
          <FilterSelect label="Manager" value={list.filters.manager_id} options={optionsFrom(people)} onChange={(v) => list.setFilter("manager_id", v)} />
          <FilterSelect label="Show" allLabel="Current" value={list.filters.archived} options={[{ value: "true", label: "Archived" }]} onChange={(v) => list.setFilter("archived", v)} />
        </ListToolbar>
        <ListTable
          {...list.table}
          columns={columns}
          rowKey={(p) => p.id}
          rowLabel={(p) => p.name}
          onRowClick={(p) => router.push(ROUTES.project(p.id))}
          rowActions={(p) => <ProjectActions project={p} row />}
          emptyTitle={list.filtered ? "No projects match" : "No projects yet"}
          emptyDescription={list.filtered ? "Try another search or filter." : "Projects appear here once you are part of one."}
        />
      </div>
      {creating ? <ProjectDialog onClose={() => setCreating(false)} onSaved={(p) => router.push(ROUTES.project(p.id))} /> : null}
    </AppPageLayout>
  );
}
