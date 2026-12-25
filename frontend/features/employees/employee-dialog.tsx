"use client";

import { FormDialog, optionsFrom, useDirectory } from "@/components/shared/kit";
import { api, useQuery } from "@/lib/api/api-client";
import type { Department, Employee, Position } from "@/lib/api/types";
import { todayIn } from "@/lib/formatters";
import { EMPLOYEE_STATUSES, optionsOf } from "@/lib/labels";
import { useSession } from "@/lib/session";

export function EmployeeDialog({ employee, onClose, onSaved }: { employee?: Employee; onClose: () => void; onSaved?: (employee: Employee) => void }) {
  const { session } = useSession();
  const departments = useQuery<Department[]>("/departments");
  const positions = useQuery<Position[]>("/positions");
  const people = useDirectory().filter((p) => p.id !== employee?.id);
  return (
    <FormDialog
      wide
      title={employee ? "Edit employee" : "New employee"}
      fields={[
        { name: "name", label: "Name", required: true, half: true },
        { name: "name_local", label: "Name in Khmer", half: true },
        { name: "code", label: "Employee code", required: true, half: true },
        { name: "hire_date", label: "Hire date", type: "date", required: true, half: true },
        { name: "email", label: "Email", type: "email", half: true },
        { name: "phone", label: "Phone", type: "tel", half: true },
        { name: "department_id", label: "Department", type: "select", half: true, options: optionsFrom(departments.data, employee?.department) },
        { name: "position_id", label: "Position", type: "select", half: true, options: optionsFrom(positions.data, employee?.position) },
        { name: "manager_id", label: "Reports to", type: "select", half: true, options: optionsFrom(people, employee?.manager), hint: "This person approves their requests." },
        { name: "status", label: "Status", type: "select", required: true, half: true, options: optionsOf(EMPLOYEE_STATUSES), hint: "Inactive and resigned people can't sign in." },
        { name: "end_date", label: "Last day", type: "date", required: true, when: (v) => v.status === "resigned" },
        { name: "notes", label: "Notes", type: "textarea" },
      ]}
      initial={
        employee
          ? { ...employee, department_id: employee.department?.id, position_id: employee.position?.id, manager_id: employee.manager?.id }
          : { status: "active", hire_date: todayIn(session!.workspace.timezone) }
      }
      submitLabel={employee ? "Save" : "Add employee"}
      onSubmit={async (values) => {
        const saved = employee ? await api.patch<Employee>(`/employees/${employee.id}`, values) : await api.post<Employee>("/employees", values);
        onSaved?.(saved);
      }}
      onClose={onClose}
    />
  );
}
