"use client";

import * as React from "react";
import { Download, FileSpreadsheet, FileText } from "lucide-react";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { DateFilter, FilterSelect, ProgressBar, Status, optionsFrom, useDirectory, useList } from "@/components/shared/kit";
import { ListTable, type ListColumn } from "@/components/shared/list-table";
import { PageHeader, PageTools } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { api, errorMessageOf, saveBlob, useQuery, type Query } from "@/lib/api/api-client";
import type { Department, Page, Project, Report, ReportColumn, ReportType } from "@/lib/api/types";
import { formatCount, formatDateTime, formatDay, todayIn } from "@/lib/formatters";
import { DAY_STATUSES, EMPLOYEE_STATUSES, MEETING_STATUSES, PROJECT_STATUSES, REQUEST_STATUSES, TASK_STATUSES, optionsOf } from "@/lib/labels";
import { useText } from "@/lib/preferences";
import { useAccess, useSession } from "@/lib/session";

type Filter = "department" | "project" | "employee";
/** Each report, the permission its records need, and the filters that apply to it. */
const REPORTS: { type: ReportType; label: string; permission: string; statuses?: readonly string[]; filters: Filter[] }[] = [
  { type: "projects", label: "Projects", permission: "projects.view", statuses: PROJECT_STATUSES, filters: ["department"] },
  { type: "tasks", label: "Tasks", permission: "tasks.view", statuses: TASK_STATUSES, filters: ["project", "department", "employee"] },
  { type: "employees", label: "Employees", permission: "employees.view", statuses: EMPLOYEE_STATUSES, filters: ["department"] },
  { type: "attendance", label: "Attendance", permission: "attendance.view", statuses: DAY_STATUSES, filters: ["department", "employee"] },
  { type: "requests", label: "Leave & Permission", permission: "requests.view", statuses: REQUEST_STATUSES, filters: ["department", "employee"] },
  { type: "documents", label: "Documents", permission: "documents.view", filters: [] },
  { type: "meetings", label: "Meetings", permission: "meetings.view", statuses: MEETING_STATUSES, filters: ["project", "department"] },
];

type Row = Report["items"][number] & { key: string };

export function ReportsPage() {
  const { can } = useAccess();
  const available = REPORTS.filter((r) => can(r.permission));
  const [type, setType] = React.useState(available[0]?.type);
  const report = available.find((r) => r.type === type);
  if (!report) return null;
  return <ReportView key={report.type} report={report} available={available} onType={setType} />;
}

function ReportView({ report, available, onType }: { report: (typeof REPORTS)[number]; available: typeof REPORTS; onType: (type: ReportType) => void }) {
  const tx = useText();
  const { can } = useAccess();
  const list = useList<Report["items"][number]>(`/reports/${report.type}`);
  const data = list.data as Report | undefined;
  // Report rows have no id; their place in the list is their key.
  const items = list.table.rows;
  const rows = React.useMemo<Row[]>(() => items.map((row, i) => ({ ...row, key: String(i) })), [items]);
  const has = (filter: Filter) => report.filters.includes(filter);
  const departments = useQuery<Department[]>(has("department") ? "/departments" : null);
  const projects = useQuery<Page<Project>>(has("project") && can("projects.view") ? "/projects" : null, { page_size: 200, sort: "name" });
  const people = useDirectory();
  const [exporting, setExporting] = React.useState(false);

  const cell = (column: ReportColumn, value: string | number | null) => {
    if (value === null || value === "") return "—";
    if (column.type === "status") return <Status value={String(value)} />;
    if (column.type === "percent") return <ProgressBar value={Number(value)} label={tx(column.label)} />;
    if (column.type === "date") return <span className="whitespace-nowrap">{formatDay(String(value))}</span>;
    if (column.type === "datetime") return <span className="whitespace-nowrap">{formatDateTime(String(value))}</span>;
    return column.type === "number" ? formatCount(Number(value)) : String(value);
  };
  const columns: ListColumn<Row>[] = (data?.columns ?? []).map((column) => ({
    id: column.key, header: column.label, sortable: true, align: column.type === "number" ? "right" : undefined, cell: (row) => cell(column, row[column.key]),
  }));

  return (
    <AppPageLayout scroll="fill">
      <div className="flex flex-col">
        <PageHeader
          title="Reports"
          actions={can("reports.export") ? <Button disabled={!data?.total} onClick={() => setExporting(true)}><Download className="size-4" />{tx("Export")}</Button> : null}
        />
        <PageTools>
          <FilterSelect label="Report" allLabel={null} value={report.type} options={available.map((r) => ({ value: r.type, label: r.label }))} onChange={(v) => onType(v as ReportType)} />
          <DateFilter label="From" value={list.filters.date_from} onChange={(v) => list.setFilter("date_from", v)} />
          <DateFilter label="To" value={list.filters.date_to} onChange={(v) => list.setFilter("date_to", v)} />
          {report.statuses ? <FilterSelect label="Status" value={list.filters.status} options={optionsOf(report.statuses)} onChange={(v) => list.setFilter("status", v)} /> : null}
          {has("project") ? <FilterSelect label="Project" value={list.filters.project_id} options={optionsFrom(projects.data?.items)} onChange={(v) => list.setFilter("project_id", v)} /> : null}
          {has("department") ? <FilterSelect label="Department" value={list.filters.department_id} options={optionsFrom(departments.data)} onChange={(v) => list.setFilter("department_id", v)} /> : null}
          {has("employee") ? <FilterSelect label="Employee" value={list.filters.employee_id} options={optionsFrom(people)} onChange={(v) => list.setFilter("employee_id", v)} /> : null}
        </PageTools>
        {data ? (
          <dl className="flex flex-wrap gap-x-10 gap-y-3 pb-4">
            {data.summary.map((s) => (
              <div key={s.label}>
                <dt className="text-sm text-muted-foreground">{tx(s.label)}</dt>
                <dd className="text-2xl font-medium tracking-tight">{typeof s.value === "number" ? formatCount(s.value) : s.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        <ListTable
          {...list.table}
          rows={rows}
          columns={columns}
          rowKey={(row) => row.key}
          emptyTitle="Nothing to report"
          emptyDescription="No records match these filters."
        />
      </div>
      {exporting ? <ExportDialog type={report.type} title={report.label} filters={list.filters} total={data?.total ?? 0} onClose={() => setExporting(false)} /> : null}
    </AppPageLayout>
  );
}

function ExportDialog({ type, title, filters, total, onClose }: { type: ReportType; title: string; filters: Query; total: number; onClose: () => void }) {
  const tx = useText();
  const { session } = useSession();
  const [format, setFormat] = React.useState<"pdf" | "xlsx">("xlsx");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const download = async () => {
    setBusy(true);
    setError(undefined);
    try {
      saveBlob(await api.blob(`/reports/${type}/export`, { ...filters, format }), `${type}-${todayIn(session!.workspace.timezone)}.${format}`);
      onClose();
    } catch (failure) {
      setError(errorMessageOf(failure));
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tx("Export")}: {tx(title)}</DialogTitle>
          <DialogDescription>{formatCount(total)} {tx("rows, with the filters you chose.")}</DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label={tx("Format")} className="grid grid-cols-2 gap-3">
          {([["xlsx", "Excel", FileSpreadsheet], ["pdf", "PDF", FileText]] as const).map(([value, label, Icon]) => (
            <button key={value} type="button" role="radio" aria-checked={format === value} onClick={() => setFormat(value)} className="flex flex-col items-center gap-2 rounded-xl border p-4 outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring aria-checked:border-primary aria-checked:bg-muted">
              <Icon className="size-6" />
              {label}
            </button>
          ))}
        </div>
        {error ? <FieldError>{tx(error)}</FieldError> : null}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>{tx("Cancel")}</Button>
          <Button disabled={busy} onClick={() => void download()}>{busy ? <Spinner className="size-4" /> : <Download className="size-4" />}{tx("Download")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
