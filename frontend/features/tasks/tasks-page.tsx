"use client";

import * as React from "react";
import { Plus } from "lucide-react";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { TaskDialog } from "@/features/tasks/task-dialogs";
import { TaskList } from "@/features/tasks/task-list";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

const MINE = { mine: true };

export function TasksPage() {
  const tx = useText();
  const { can } = useAccess();
  const [creating, setCreating] = React.useState(false);
  const [openId, setOpenId] = React.useState<string | null>(null);
  return (
    <AppPageLayout scroll="fill">
      <div className="flex flex-col">
        <PageHeader
          title="My Tasks"
          actions={
            can("tasks.create") ? (
              <Button onClick={() => setCreating(true)}>
                <Plus className="size-4" />
                {tx("New task")}
              </Button>
            ) : null
          }
        />
        <TaskList fixed={MINE} showProject openId={openId} onOpen={setOpenId} />
      </div>
      {creating ? <TaskDialog onClose={() => setCreating(false)} /> : null}
    </AppPageLayout>
  );
}
