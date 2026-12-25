"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { FilterSelect, ListToolbar, Status, optionsFrom, useList } from "@/components/shared/kit";
import { ListTable, StackedCell, type ListColumn } from "@/components/shared/list-table";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { EmployeeActions } from "@/features/employees/employee-actions";
import { EmployeeDialog } from "@/features/employees/employee-dialog";
import { useQuery } from "@/lib/api/api-client";
import type { Department, Employee } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { formatDay } from "@/lib/formatters";
import { EMPLOYEE_STATUSES, optionsOf } from "@/lib/labels";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

const COLUMNS: ListColumn<Employee>[] = [
  { id: "name", header: "Employee", sortable: true, className: "max-w-64", cell: (e) => <StackedCell primary={<span className="font-medium">{e.name}</span>} secondary={e.name_local ?? e.email ?? ""} /> },
  { id: "code", header: "Code", sortable: true, className: "hidden sm:table-cell", cell: (e) => e.code },
  { id: "department", header: "Department", sortable: true, className: "hidden md:table-cell", cell: (e) => e.department?.name ?? "—" },
  { id: "position", header: "Position", sortable: true, className: "hidden lg:table-cell", cell: (e) => e.position?.name ?? "—" },
  { id: "manager", header: "Reports to", sortable: true, className: "hidden xl:table-cell", cell: (e) => e.manager?.name ?? "—" },
  { id: "hire_date", header: "Hire date", sortable: true, className: "hidden lg:table-cell", cell: (e) => formatDay(e.hire_date) },
  { id: "status", header: "Status", sortable: true, cell: (e) => <Status value={e.status} /> },
];

export function EmployeesPage() {
  const tx = useText();
  const router = useRouter();
  const { can } = useAccess();
  const list = useList<Employee>("/employees", { sort: "name", filters: { status: "active" } });
  const departments = useQuery<Department[]>("/departments");
  const [creating, setCreating] = React.useState(false);
  return (
    <AppPageLayout scroll="fill">
      <div className="flex flex-col">
        <PageHeader
          title="Employee List"
          actions={can("employees.create") ? <Button onClick={() => setCreating(true)}><Plus className="size-4" />{tx("New employee")}</Button> : null}
        />
        <ListToolbar list={list} placeholder="Search employees">
          <FilterSelect label="Status" value={list.filters.status} options={optionsOf(EMPLOYEE_STATUSES)} onChange={(v) => list.setFilter("status", v)} />
          <FilterSelect label="Department" value={list.filters.department_id} options={optionsFrom(departments.data)} onChange={(v) => list.setFilter("department_id", v)} />
        </ListToolbar>
        <ListTable {...list.table} columns={COLUMNS} rowKey={(e) => e.id} rowLabel={(e) => e.name} onRowClick={(e) => router.push(ROUTES.employee(e.id))} rowActions={(e) => <EmployeeActions employee={e} row />} emptyTitle="No employees found" emptyDescription="Try another search or filter." />
      </div>
      {creating ? <EmployeeDialog onClose={() => setCreating(false)} onSaved={(e) => router.push(ROUTES.employee(e.id))} /> : null}
    </AppPageLayout>
  );
}
