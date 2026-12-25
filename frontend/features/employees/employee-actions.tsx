"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { ConfirmDialog, RowMenu } from "@/components/shared/kit";
import { Button } from "@/components/ui/button";
import { EmployeeDialog } from "@/features/employees/employee-dialog";
import { api } from "@/lib/api/api-client";
import type { Employee } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

/** What can be done with an employee: "…" in the list, or an Edit button and "…" on their own page. */
export function EmployeeActions({ employee, row, onDeleted }: { employee: Employee; row?: boolean; onDeleted?: () => void }) {
  const tx = useText();
  const router = useRouter();
  const { can } = useAccess();
  const [dialog, setDialog] = React.useState<"edit" | "delete" | null>(null);
  const close = () => setDialog(null);
  return (
    <>
      {can("employees.edit") && !row ? <Button variant="outline" onClick={() => setDialog("edit")}>{tx("Edit")}</Button> : null}
      <RowMenu
        label={employee.name}
        items={[
          { label: "Open", hidden: !row, onSelect: () => router.push(ROUTES.employee(employee.id)) },
          { label: "Edit", hidden: !row || !can("employees.edit"), onSelect: () => setDialog("edit") },
          { label: "Delete", destructive: true, hidden: !can("employees.delete"), onSelect: () => setDialog("delete") },
        ]}
      />
      {dialog === "edit" ? <EmployeeDialog employee={employee} onClose={close} /> : null}
      {dialog === "delete" ? (
        <ConfirmDialog
          title="Delete this employee?"
          description="Only someone without any history can be deleted. For people who left, set the status to Resigned instead."
          confirmLabel="Delete employee"
          onConfirm={async () => {
            await api.delete(`/employees/${employee.id}`);
            onDeleted?.();
          }}
          onClose={close}
        />
      ) : null}
    </>
  );
}
