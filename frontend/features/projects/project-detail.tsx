"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { Attachments } from "@/components/shared/attachments";
import { Details, ProgressBar, Status } from "@/components/shared/kit";
import { PageHeader, PageTabs } from "@/components/shared/page-header";
import { ErrorState, LoadingState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ProjectActions } from "@/features/projects/project-actions";
import { OverdueBadge } from "@/features/projects/projects-page";
import { TaskDialog } from "@/features/tasks/task-dialogs";
import { TaskList } from "@/features/tasks/task-list";
import { useQuery } from "@/lib/api/api-client";
import type { Project } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { formatDay } from "@/lib/formatters";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

export function ProjectDetail({ id }: { id: string }) {
  const tx = useText();
  const router = useRouter();
  const pathname = usePathname();
  const openTask = useSearchParams().get("task");
  const { can } = useAccess();
  const { data: project, error } = useQuery<Project>(`/projects/${id}`);
  const [adding, setAdding] = React.useState(false);
  const fixed = React.useMemo(() => ({ project_id: id }), [id]);

  if (error) return <AppPageLayout><ErrorState message={error} action={<Button variant="outline" onClick={() => router.push(ROUTES.projects)}>{tx("All Projects")}</Button>} /></AppPageLayout>;
  if (!project) return <AppPageLayout><LoadingState /></AppPageLayout>;

  const closed = project.status === "completed" || project.status === "cancelled";

  return (
    <AppPageLayout scroll="fill">
      <div className="flex flex-col">
        <PageHeader
          title={
            <span className="flex flex-wrap items-center gap-2">
              {project.name}
              {project.is_overdue ? <OverdueBadge /> : null}
              {project.archived_at ? <Badge variant="secondary">{tx("Archived")}</Badge> : null}
            </span>
          }
          status={<Status value={project.status} />}
          actions={
            <>
              {can("tasks.create") && project.can_edit && !closed && !project.archived_at ? (
                <Button onClick={() => setAdding(true)}>
                  <Plus className="size-4" />
                  {tx("New task")}
                </Button>
              ) : null}
              <ProjectActions project={project} onDeleted={() => router.push(ROUTES.projects)} />
            </>
          }
        />
        <Tabs defaultValue="tasks" className="min-h-0 flex-1">
          <PageTabs>
            <TabsList>
              <TabsTrigger value="tasks">{tx("Tasks")}</TabsTrigger>
              <TabsTrigger value="overview">{tx("Overview")}</TabsTrigger>
            </TabsList>
          </PageTabs>
          <TabsContent value="tasks" className="flex min-h-0 flex-col">
            <TaskList
              fixed={fixed}
              assignees={[project.manager, ...project.members]}
              openId={openTask}
              onOpen={(task) => router.replace(task ? `${pathname}?task=${task}` : pathname, { scroll: false })}
            />
          </TabsContent>
          <TabsContent value="overview" className="min-h-0 overflow-y-auto">
            <div className="grid max-w-3xl gap-6">
              {project.description ? <p className="whitespace-pre-wrap">{project.description}</p> : null}
              <Details
                items={[
                  ["Code", project.code],
                  ["Progress", <span key="g" className="flex flex-wrap items-center gap-x-3"><ProgressBar value={project.progress} label={tx("Progress")} />{project.tasks_done}/{project.tasks_total} {tx("tasks done")}</span>],
                  ["Manager", project.manager.name],
                  ["Priority", <Status key="p" value={project.priority} />],
                  ["Start date", formatDay(project.start_date)],
                  ["Due date", formatDay(project.due_date)],
                  ["Members", project.members.map((m) => m.name).join(", ") || undefined],
                ]}
              />
              <Attachments type="project" id={id} />
            </div>
          </TabsContent>
        </Tabs>
      </div>
      {adding ? <TaskDialog projectId={id} onClose={() => setAdding(false)} /> : null}
    </AppPageLayout>
  );
}
