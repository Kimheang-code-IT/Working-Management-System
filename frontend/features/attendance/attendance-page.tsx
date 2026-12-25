"use client";

import * as React from "react";
import { Plus } from "lucide-react";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { DateFilter, Details, FilterSelect, FormDialog, ListToolbar, RowMenu, Status, optionsFrom, peopleOptions, useDirectory, useList } from "@/components/shared/kit";
import { ListTable, StackedCell, type ListColumn } from "@/components/shared/list-table";
import { PageHeader, PageTools } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AttendanceTabs } from "@/features/attendance/attendance-tabs";
import { CheckInCard } from "@/features/attendance/check-in-card";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { api, useQuery } from "@/lib/api/api-client";
import type { AttendanceCorrection, AttendanceDay, AttendanceSummary, Department } from "@/lib/api/types";
import { addDays, clockIn, formatDateTime, formatDay, formatMinutes, formatTime, todayIn, zonedIso } from "@/lib/formatters";
import { DAY_STATUSES, optionsOf } from "@/lib/labels";
import { useText } from "@/lib/preferences";
import { useAccess, useSession } from "@/lib/session";

const time = (iso: string | null) => (iso ? formatTime(iso) : "—");
/** The time, and the QR station when one was scanned. */
const place = (iso: string | null, station: string | null) => (station ? `${time(iso)} · ${station}` : time(iso));
/** Days nobody checked in have no id. */
const rowKey = (d: AttendanceDay) => `${d.employee.id}:${d.date}`;
const span = (minutes: number) => (minutes ? formatMinutes(minutes) : "—");

/** One's own history; people without an employee profile get the records instead. */
export function MyAttendancePage() {
  const { employeeId } = useAccess();
  return <AttendancePage employeeId={employeeId ?? null} />;
}

export function AttendanceRecordsPage() {
  return <AttendancePage employeeId={null} />;
}

function AttendancePage({ employeeId }: { employeeId: string | null }) {
  const tx = useText();
  const { session } = useSession();
  const { can } = useAccess();
  const today = todayIn(session!.workspace.timezone);
  const own = !!employeeId;
  // One's own history opens on a month, a team on today.
  const list = useList<AttendanceDay>("/attendance", { filters: { date_from: own ? addDays(today, -30) : today, date_to: today }, fixed: own ? { employee_id: employeeId } : undefined, rowId: rowKey });
  const summary = useQuery<AttendanceSummary>(own ? null : "/attendance/summary").data;
  useLiveRefresh();
  const departments = useQuery<Department[]>(own ? null : "/departments");
  const [open, setOpen] = React.useState<AttendanceDay | null>(null);
  const [correcting, setCorrecting] = React.useState<AttendanceDay | "new" | null>(null);

  const columns: ListColumn<AttendanceDay>[] = [
    { id: "date", header: "Date", cell: (d) => <span className="whitespace-nowrap">{formatDay(d.date)}</span> },
    ...(own ? [] : [{ id: "employee", header: "Employee", className: "max-w-56", cell: (d: AttendanceDay) => <StackedCell primary={d.employee.name} secondary={d.employee.code} /> }]),
    { id: "status", header: "Status", cell: (d) => <span className="flex items-center gap-2"><Status value={d.status} />{d.corrected ? <Badge variant="secondary">{tx("Corrected")}</Badge> : null}</span> },
    { id: "in", header: "Check-in", className: "hidden sm:table-cell", cell: (d) => time(d.check_in_at) },
    { id: "out", header: "Check-out", className: "hidden sm:table-cell", cell: (d) => time(d.check_out_at) },
    { id: "worked", header: "Worked", className: "hidden md:table-cell", cell: (d) => span(d.worked_minutes) },
    { id: "late", header: "Late", className: "hidden lg:table-cell", cell: (d) => span(d.late_minutes) },
    { id: "early", header: "Left early", className: "hidden lg:table-cell", cell: (d) => span(d.early_minutes) },
  ];

  const filters = (
    <>
      <DateFilter label="From" value={list.filters.date_from} onChange={(v) => list.setFilter("date_from", v)} />
      <DateFilter label="To" value={list.filters.date_to} onChange={(v) => list.setFilter("date_to", v)} />
      <FilterSelect label="Status" value={list.filters.status} options={optionsOf(DAY_STATUSES)} onChange={(v) => list.setFilter("status", v)} />
      {own ? null : <FilterSelect label="Department" value={list.filters.department_id} options={optionsFrom(departments.data)} onChange={(v) => list.setFilter("department_id", v)} />}
    </>
  );

  return (
    <AppPageLayout scroll="fill">
      <div className="flex flex-col">
        <PageHeader
          title="Attendance"
          actions={
            summary?.can_record ? (
              <Button variant="outline" onClick={() => setCorrecting("new")}>
                <Plus className="size-4" />
                {tx("Record a missed day")}
              </Button>
            ) : null
          }
        />
        <AttendanceTabs current={own ? "mine" : "records"} />
        {own && can("attendance.create") ? <div className="pb-4"><CheckInCard /></div> : null}
        {summary ? <SummaryRow summary={summary} /> : null}
        {own ? <PageTools>{filters}</PageTools> : <ListToolbar list={list} placeholder="Search employees">{filters}</ListToolbar>}
        <ListTable
          {...list.table}
          columns={columns}
          rowKey={rowKey}
          rowLabel={(d) => `${d.employee.name}, ${formatDay(d.date)}`}
          onRowClick={setOpen}
          rowActions={(d) => <RowMenu label={`${d.employee.name}, ${d.date}`} items={[{ label: "Open", onSelect: () => setOpen(d) }, { label: "Correct times", hidden: !d.can_correct, onSelect: () => setCorrecting(d) }]} />}
          emptyTitle="No attendance found"
          emptyDescription="Try another period or filter."
        />
      </div>
      {open ? <DayDialog day={open} onClose={() => setOpen(null)} /> : null}
      {correcting ? <CorrectDialog day={correcting === "new" ? null : correcting} onClose={() => setCorrecting(null)} /> : null}
    </AppPageLayout>
  );
}

/** Today's numbers, whatever period the list shows. */
function SummaryRow({ summary }: { summary: AttendanceSummary }) {
  const tx = useText();
  const items: [string, number][] = [["Expected today", summary.expected], ["Checked in", summary.present], ["Late", summary.late], ["On leave", summary.on_leave], ["Absent", summary.absent]];
  return (
    <dl className="flex flex-wrap gap-x-8 gap-y-2 pb-4 text-sm">
      {items.map(([label, value]) => (
        <div key={label} className="flex items-baseline gap-2">
          <dt className="text-muted-foreground">{tx(label)}</dt>
          <dd className="font-medium tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function DayDialog({ day, onClose }: { day: AttendanceDay; onClose: () => void }) {
  const tx = useText();
  const history = useQuery<AttendanceCorrection[]>(day.id && day.corrected ? `/attendance/${day.id}/corrections` : null);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{day.employee.name}</DialogTitle>
          <DialogDescription>{formatDay(day.date)}</DialogDescription>
        </DialogHeader>
        <Details
          items={[
            ["Status", <Status key="s" value={day.status} />],
            ["Worked", span(day.worked_minutes)],
            ["Check-in", place(day.check_in_at, day.check_in_station)],
            ["Check-out", place(day.check_out_at, day.check_out_station)],
            ["Late", span(day.late_minutes)],
            ["Left early", span(day.early_minutes)],
            ["Excused by permission", span(day.excused_minutes)],
          ]}
        />
        {day.corrected ? (
          <section>
            <h3 className="text-sm font-medium">{tx("Corrections")}</h3>
            {history.error ? <p className="text-sm text-destructive">{history.error}</p> : null}
            <ul className="mt-2 flex flex-col gap-3 text-sm">
              {history.data?.map((c) => (
                <li key={c.id}>
                  {time(c.old_check_in_at)} – {time(c.old_check_out_at)} → {time(c.new_check_in_at)} – {time(c.new_check_out_at)}
                  <span className="block">{c.reason}</span>
                  <span className="block text-xs text-muted-foreground">{c.corrected_by} · {formatDateTime(c.created_at)}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Times are entered in the workspace's time zone: that is the zone a working day belongs to. */
function CorrectDialog({ day, onClose }: { day: AttendanceDay | null; onClose: () => void }) {
  const { session } = useSession();
  const { employeeId } = useAccess();
  const people = useDirectory().filter((p) => p.id !== employeeId);
  const zone = session!.workspace.timezone;
  return (
    <FormDialog
      title={day ? "Correct times" : "Record a missed day"}
      description={day ? `${day.employee.name}, ${formatDay(day.date)}` : "For someone who worked but couldn't check in."}
      fields={[
        ...(day ? [] : [
          { name: "employee_id", label: "Employee", type: "select" as const, required: true, options: peopleOptions(people) },
          { name: "date", label: "Date", type: "date" as const, required: true },
        ]),
        { name: "check_in_at", label: "Check-in", type: "time", required: true, half: true },
        { name: "check_out_at", label: "Check-out", type: "time", half: true },
        { name: "reason", label: "Reason", type: "textarea", required: true, hint: "Kept with the old times in the history." },
      ]}
      initial={{ check_in_at: day?.check_in_at ? clockIn(day.check_in_at, zone) : "", check_out_at: day?.check_out_at ? clockIn(day.check_out_at, zone) : "" }}
      onSubmit={(values) => {
        const date = day?.date ?? String(values.date);
        const iso = (value: unknown) => (value ? zonedIso(date, String(value), zone) : null);
        const body = { employee_id: day?.employee.id ?? values.employee_id, date, check_in_at: iso(values.check_in_at), check_out_at: iso(values.check_out_at), reason: values.reason };
        return api.post(day?.id ? `/attendance/${day.id}/correct` : "/attendance", body);
      }}
      onClose={onClose}
    />
  );
}
