"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { Details, Status } from "@/components/shared/kit";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState, LoadingState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { EmployeeActions } from "@/features/employees/employee-actions";
import { BalanceTable } from "@/features/requests/balances";
import { useQuery } from "@/lib/api/api-client";
import type { AttendanceDay, Employee, Page } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { addDays, formatDay, formatMinutes, todayIn } from "@/lib/formatters";
import { useText } from "@/lib/preferences";
import { useAccess, useSession } from "@/lib/session";

export function EmployeeDetail({ id }: { id: string }) {
  const tx = useText();
  const router = useRouter();
  const { can } = useAccess();
  const { session } = useSession();
  const today = todayIn(session!.workspace.timezone);
  const { data: employee, error } = useQuery<Employee>(`/employees/${id}`);
  const days = useQuery<Page<AttendanceDay>>(can("attendance.view") ? "/attendance" : null, { employee_id: id, date_from: addDays(today, -13), date_to: today, page_size: 14 });

  if (error) return <AppPageLayout><ErrorState message={error} action={<Button variant="outline" onClick={() => router.push(ROUTES.employees)}>{tx("Employee List")}</Button>} /></AppPageLayout>;
  if (!employee) return <AppPageLayout><LoadingState /></AppPageLayout>;
  return (
    <AppPageLayout>
      <div className="flex max-w-4xl flex-col">
        <PageHeader
          title={employee.name}
          status={<Status value={employee.status} />}
          actions={<EmployeeActions employee={employee} onDeleted={() => router.push(ROUTES.employees)} />}
        />
        <div className="flex flex-col gap-8 pb-6">
          <Details
            items={[
              ["Code", employee.code],
              ["Name in Khmer", employee.name_local ? <span key="n" lang="km">{employee.name_local}</span> : null],
              ["Department", employee.department?.name],
              ["Position", employee.position?.name],
              ["Reports to", employee.manager ? <Link key="m" className="hover:underline" href={ROUTES.employee(employee.manager.id)}>{employee.manager.name}</Link> : null],
              ["Email", employee.email],
              ["Phone", employee.phone],
              ["Hire date", formatDay(employee.hire_date)],
              ...(employee.end_date ? [["Last day", formatDay(employee.end_date)] as [string, React.ReactNode]] : []),
              ["Account", employee.user ? `${employee.user.email}${employee.user.is_active ? "" : ` (${tx("Inactive")})`}` : tx("No account")],
              ["Notes", employee.notes],
            ]}
          />
          {can("requests.view") ? (
            <section>
              <h2 className="mb-3 text-base font-medium">{tx("Leave balances")}</h2>
              <BalanceTable employeeId={id} />
            </section>
          ) : null}
          {can("attendance.view") ? (
            <section>
              <h2 className="mb-3 text-base font-medium">{tx("Attendance in the last two weeks")}</h2>
              {days.error ? <p className="text-sm text-destructive">{days.error}</p> : null}
              <ul className="divide-y rounded-xl border text-sm">
                {days.data?.items.map((d) => (
                  <li key={d.date} className="flex items-center gap-4 px-4 py-2.5">
                    <span className="w-28">{formatDay(d.date)}</span>
                    <span className="flex-1"><Status value={d.status} /></span>
                    <span className="text-muted-foreground tabular-nums">{d.worked_minutes ? formatMinutes(d.worked_minutes) : ""}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </AppPageLayout>
  );
}
