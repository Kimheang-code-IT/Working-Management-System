"use client";

import * as React from "react";

import { FilterSelect, FormDialog, ListToolbar, RowMenu, useList } from "@/components/shared/kit";
import { ListTable, type ListColumn } from "@/components/shared/list-table";
import { api } from "@/lib/api/api-client";
import type { LeaveBalance } from "@/lib/api/types";
import { todayIn } from "@/lib/formatters";
import { useAccess, useSession } from "@/lib/session";

/** Leave of one person, or of everyone the reader may see. */
export function BalanceTable({ employeeId }: { employeeId?: string }) {
  const { session } = useSession();
  const { can, employeeId: me } = useAccess();
  const year = Number(todayIn(session!.workspace.timezone).slice(0, 4));
  const list = useList<LeaveBalance>("/leave-balances", { sort: "employee", filters: { year }, fixed: employeeId ? { employee_id: employeeId } : undefined });
  const [adjusting, setAdjusting] = React.useState<LeaveBalance | null>(null);
  const columns: ListColumn<LeaveBalance>[] = [
    ...(employeeId ? [] : [{ id: "employee", header: "Employee", sortable: true, cell: (b: LeaveBalance) => b.employee.name }]),
    { id: "leave_type", header: "Leave type", sortable: true, cell: (b) => b.leave_type.name },
    { id: "entitled", header: "Entitled", className: "hidden sm:table-cell", cell: (b) => b.entitled },
    { id: "used", header: "Used", className: "hidden sm:table-cell", cell: (b) => b.used },
    { id: "pending", header: "Pending", className: "hidden sm:table-cell", cell: (b) => b.pending },
    { id: "remaining", header: "Remaining", sortable: true, cell: (b) => <span className="font-medium">{b.remaining}</span> },
  ];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {employeeId ? null : (
        <ListToolbar list={list} placeholder="Search employees">
          <FilterSelect label="Year" allLabel={null} value={list.filters.year} options={[year - 1, year, year + 1].map((y) => ({ value: String(y), label: String(y) }))} onChange={(v) => list.setFilter("year", v)} />
        </ListToolbar>
      )}
      <ListTable
        {...list.table}
        columns={columns}
        rowKey={(b) => b.id}
        rowLabel={(b) => `${b.employee.name}: ${b.leave_type.name}`}
        rowActions={can("requests.manage") ? (b) => <RowMenu label={`${b.employee.name}: ${b.leave_type.name}`} items={[{ label: "Adjust balance", hidden: b.employee.id === me, onSelect: () => setAdjusting(b) }]} /> : undefined}
        emptyTitle="No leave balances"
        emptyDescription="Balances are created for leave types with a yearly limit."
      />
      {adjusting ? (
        <FormDialog
          title="Adjust balance"
          description={`${adjusting.employee.name}, ${adjusting.leave_type.name} ${adjusting.year}`}
          fields={[
            { name: "entitled", label: "Days this year", type: "number", step: 0.5, required: true },
            { name: "reason", label: "Reason", type: "textarea", required: true },
          ]}
          initial={{ entitled: adjusting.entitled }}
          onSubmit={(values) => api.patch(`/leave-balances/${adjusting.id}`, values)}
          onClose={() => setAdjusting(null)}
        />
      ) : null}
    </div>
  );
}
