"use client";

import * as React from "react";
import { Plus } from "lucide-react";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { ConfirmDialog, FormDialog, RowMenu, optionsFrom, useDirectory, type FormField } from "@/components/shared/kit";
import { ListTable, StackedCell, type ListColumn } from "@/components/shared/list-table";
import { PageHeader, PageTabs, PageTools } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, refreshQueries, useQuery } from "@/lib/api/api-client";
import type { Department, Position } from "@/lib/api/types";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

type Row = Position & Partial<Pick<Department, "head">>;

export function DepartmentsPage() {
  const tx = useText();
  return (
    <AppPageLayout scroll="fill">
      <div className="flex flex-col">
        <PageHeader title="Departments" />
        <Tabs defaultValue="departments" className="min-h-0 flex-1">
          <PageTabs>
            <TabsList>
              <TabsTrigger value="departments">{tx("Departments")}</TabsTrigger>
              <TabsTrigger value="positions">{tx("Positions")}</TabsTrigger>
            </TabsList>
          </PageTabs>
          <TabsContent value="departments" className="flex min-h-0 flex-col"><Catalogue path="/departments" noun="department" /></TabsContent>
          <TabsContent value="positions" className="flex min-h-0 flex-col"><Catalogue path="/positions" noun="position" /></TabsContent>
        </Tabs>
      </div>
    </AppPageLayout>
  );
}

function Catalogue({ path, noun }: { path: "/departments" | "/positions"; noun: "department" | "position" }) {
  const tx = useText();
  const { can } = useAccess();
  const manage = can("employees.manage");
  const people = useDirectory();
  const { data, error, loading } = useQuery<Row[]>(path);
  const [editing, setEditing] = React.useState<Row | "new" | null>(null);
  const [removing, setRemoving] = React.useState<Row | null>(null);
  const department = noun === "department";
  const row = editing === "new" ? null : editing;

  const columns: ListColumn<Row>[] = [
    { id: "name", header: "Name", className: "max-w-80", cell: (r) => <StackedCell primary={<span className="font-medium">{r.name}</span>} secondary={r.description ?? ""} /> },
    ...(department ? [{ id: "head", header: "Head", className: "hidden sm:table-cell", cell: (r: Row) => r.head?.name ?? "—" }] : []),
    { id: "count", header: "Active employees", cell: (r) => r.employee_count },
  ];
  const fields: FormField[] = [
    { name: "name", label: "Name", required: true },
    ...(department ? [{ name: "head_id", label: "Head", type: "select" as const, options: optionsFrom(people, row?.head) }] : []),
    { name: "description", label: "Description", type: "textarea" },
  ];
  return (
    <>
      {manage ? (
        <PageTools>
          <Button onClick={() => setEditing("new")}><Plus className="size-4" />{tx(`New ${noun}`)}</Button>
        </PageTools>
      ) : null}
      <ListTable
        density="compact"
        columns={columns}
        rows={data ?? []}
        loading={loading}
        error={error}
        onRetry={refreshQueries}
        rowKey={(r) => r.id}
        rowLabel={(r) => r.name}
        rowActions={manage ? (r) => <RowMenu label={r.name} items={[{ label: "Edit", onSelect: () => setEditing(r) }, { label: "Delete", destructive: true, onSelect: () => setRemoving(r) }]} /> : undefined}
        emptyTitle="Nothing here yet"
      />
      {editing ? (
        <FormDialog
          title={row ? `Edit ${noun}` : `New ${noun}`}
          fields={fields}
          initial={row ? { ...row, head_id: row.head?.id } : {}}
          onSubmit={(values) => (row ? api.patch(`${path}/${row.id}`, values) : api.post(path, values))}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {removing ? (
        <ConfirmDialog title={`Delete this ${noun}?`} description="It can only be deleted while no employee uses it." confirmLabel="Delete" onConfirm={() => api.delete(`${path}/${removing.id}`)} onClose={() => setRemoving(null)} />
      ) : null}
    </>
  );
}
