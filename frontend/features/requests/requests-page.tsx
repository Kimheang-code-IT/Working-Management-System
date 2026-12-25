"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { Attachments } from "@/components/shared/attachments";
import { ConfirmDialog, Details, FilterSelect, FormDialog, ListToolbar, RowMenu, Status, optionsFrom, useList, type Values } from "@/components/shared/kit";
import { ListTable, StackedCell, type ListColumn } from "@/components/shared/list-table";
import { PageHeader, PageTabs } from "@/components/shared/page-header";
import { ErrorState, LoadingState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BalanceTable } from "@/features/requests/balances";
import { api, useQuery, type Query } from "@/lib/api/api-client";
import type { EmployeeRequest, LeaveType } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { formatDateTime, formatDay } from "@/lib/formatters";
import { PERMISSION_TYPES, REQUEST_STATUSES, labelOf, optionsOf } from "@/lib/labels";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

const typeOf = (r: EmployeeRequest) => r.leave_type?.name ?? labelOf(r.permission_type ?? r.kind);
const period = (r: EmployeeRequest) => (r.start_date === r.end_date ? formatDay(r.start_date) : `${formatDay(r.start_date)} – ${formatDay(r.end_date)}`);

const MINE = { mine: true };
const TO_DECIDE = { to_decide: true };

export function RequestsPage() {
  const tx = useText();
  const router = useRouter();
  const { can, scope, employeeId } = useAccess();
  const openId = useSearchParams().get("request");
  const [creating, setCreating] = React.useState(false);
  const setOpen = (id: string | null) => router.replace(id ? `${ROUTES.requests}?request=${id}` : ROUTES.requests, { scroll: false });
  const decides = can("requests.approve");
  const others = scope("requests.view") !== "own";
  const tabs: [string, string, React.ReactNode][] = [
    ...(decides ? [["decide", "To decide", <RequestList key="d" fixed={TO_DECIDE} onOpen={setOpen} />] as [string, string, React.ReactNode]] : []),
    ...(employeeId ? [["mine", "My requests", <RequestList key="m" fixed={MINE} mine onOpen={setOpen} />] as [string, string, React.ReactNode]] : []),
    ...(others ? [["all", "All requests", <RequestList key="a" onOpen={setOpen} />] as [string, string, React.ReactNode]] : []),
    ["balances", "Leave balances", <BalanceTable key="b" employeeId={others ? undefined : (employeeId ?? undefined)} />],
  ];
  return (
    <AppPageLayout scroll="fill">
      <div className="flex flex-col">
        <PageHeader
          title="Leave & Permission"
          actions={employeeId && can("requests.create") ? <Button onClick={() => setCreating(true)}><Plus className="size-4" />{tx("New request")}</Button> : null}
        />
        <Tabs defaultValue={tabs[0][0]} className="min-h-0 flex-1">
          <PageTabs>
            <TabsList>
              {tabs.map(([value, label]) => <TabsTrigger key={value} value={value}>{tx(label)}</TabsTrigger>)}
            </TabsList>
          </PageTabs>
          {tabs.map(([value, , content]) => <TabsContent key={value} value={value} className="flex min-h-0 flex-col">{content}</TabsContent>)}
        </Tabs>
      </div>
      {creating ? <RequestDialog onClose={() => setCreating(false)} /> : null}
      {openId ? <RequestDetail key={openId} id={openId} onClose={() => setOpen(null)} /> : null}
    </AppPageLayout>
  );
}

function RequestList({ fixed, mine, onOpen }: { fixed?: Query; mine?: boolean; onOpen: (id: string) => void }) {
  const tx = useText();
  const list = useList<EmployeeRequest>("/requests", { sort: "-start_date", fixed });
  const columns: ListColumn<EmployeeRequest>[] = [
    ...(mine ? [] : [{ id: "employee", header: "Employee", sortable: true, cell: (r: EmployeeRequest) => <span className="font-medium">{r.employee.name}</span> }]),
    { id: "type", header: "Type", cell: (r) => <StackedCell primary={tx(typeOf(r))} secondary={tx(labelOf(r.kind))} /> },
    { id: "start_date", header: "Period", sortable: true, className: "hidden sm:table-cell", cell: (r) => <StackedCell primary={period(r)} secondary={r.kind === "leave" ? `${r.days} ${tx(r.days === 1 ? "day" : "days")}` : `${r.start_time}–${r.end_time}`} /> },
    { id: "reason", header: "Reason", className: "hidden max-w-64 truncate lg:table-cell", cell: (r) => r.reason },
    { id: "status", header: "Status", sortable: true, cell: (r) => <Status value={r.status} /> },
  ];
  return (
    <>
      <ListToolbar list={list} placeholder="Search requests">
        <FilterSelect label="Kind" value={list.filters.kind} options={optionsOf(["leave", "permission"])} onChange={(v) => list.setFilter("kind", v)} />
        {fixed === TO_DECIDE ? null : <FilterSelect label="Status" value={list.filters.status} options={optionsOf(REQUEST_STATUSES)} onChange={(v) => list.setFilter("status", v)} />}
      </ListToolbar>
      <ListTable
        {...list.table}
        columns={columns}
        rowKey={(r) => r.id}
        rowLabel={(r) => `${r.employee.name}: ${typeOf(r)}`}
        onRowClick={(r) => onOpen(r.id)}
        rowActions={(r) => <RequestActions request={r} onOpen={() => onOpen(r.id)} />}
        emptyTitle={fixed === TO_DECIDE && !list.filtered ? "Nothing is waiting for you" : "No requests found"}
      />
    </>
  );
}

type Decision = "approve" | "reject" | "cancel";

function DecisionDialog({ request: r, action, onClose }: { request: EmployeeRequest; action: Decision; onClose: () => void }) {
  const shared = { onConfirm: (note: string) => api.post(`/requests/${r.id}/${action}`, { note }), onClose };
  if (action === "approve") return <ConfirmDialog title="Approve this request?" description="The employee is told right away." confirmLabel="Approve" destructive={false} reason="optional" {...shared} />;
  if (action === "reject") return <ConfirmDialog title="Reject this request?" description="The employee sees your reason." confirmLabel="Reject" reason="required" {...shared} />;
  return <ConfirmDialog title="Cancel this request?" description={r.status === "approved" ? "Approved leave days go back to the balance." : "It will no longer be decided."} confirmLabel="Cancel request" reason={r.status === "approved" ? "required" : "optional"} {...shared} />;
}

/** "…" of a request in a list. */
function RequestActions({ request: r, onOpen }: { request: EmployeeRequest; onOpen: () => void }) {
  const [action, setAction] = React.useState<Decision | null>(null);
  return (
    <>
      <RowMenu
        label={`${r.employee.name}: ${typeOf(r)}`}
        items={[
          { label: "Open", onSelect: onOpen },
          { label: "Approve", hidden: !r.can_decide, onSelect: () => setAction("approve") },
          { label: "Reject", destructive: true, hidden: !r.can_decide, onSelect: () => setAction("reject") },
          { label: "Cancel request", destructive: true, hidden: !r.can_cancel, onSelect: () => setAction("cancel") },
        ]}
      />
      {action ? <DecisionDialog request={r} action={action} onClose={() => setAction(null)} /> : null}
    </>
  );
}

function RequestDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const tx = useText();
  const { data: r, error } = useQuery<EmployeeRequest>(`/requests/${id}`);
  const [action, setAction] = React.useState<Decision | null>(null);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{r ? `${tx(typeOf(r))}: ${r.employee.name}` : tx("Request")}</DialogTitle>
          <DialogDescription>{r ? `${tx("Sent")} ${formatDateTime(r.created_at)}` : null}</DialogDescription>
        </DialogHeader>
        {error ? <ErrorState message={error} /> : !r ? <LoadingState /> : (
          <>
            <Details
              items={[
                ["Status", <Status key="s" value={r.status} />],
                ["Period", period(r)],
                r.kind === "leave" ? ["Working days", `${r.days}${r.day_part === "full" ? "" : ` (${tx(labelOf(r.day_part))})`}`] : ["Time", `${r.start_time}–${r.end_time}`],
                ["Approver", r.approver?.name ?? tx("Anyone who approves all requests")],
                ...(r.decided_by ? [["Decided by", `${r.decided_by}, ${r.decided_at ? formatDateTime(r.decided_at) : ""}`] as [string, React.ReactNode]] : []),
                ...(r.decision_note ? [["Decision note", r.decision_note] as [string, React.ReactNode]] : []),
              ]}
            />
            <div className="text-sm">
              <p className="text-xs text-muted-foreground">{tx("Reason")}</p>
              <p className="mt-0.5 whitespace-pre-wrap">{r.reason}</p>
            </div>
            <Attachments type="request" id={id} canAdd={r.status === "pending"} />
            {r.can_decide || r.can_cancel ? (
              <DialogFooter>
                {r.can_cancel ? <Button variant="ghost" onClick={() => setAction("cancel")}>{tx("Cancel request")}</Button> : null}
                {r.can_decide ? <Button variant="destructive" onClick={() => setAction("reject")}>{tx("Reject")}</Button> : null}
                {r.can_decide ? <Button onClick={() => setAction("approve")}>{tx("Approve")}</Button> : null}
              </DialogFooter>
            ) : null}
          </>
        )}
        {r && action ? <DecisionDialog request={r} action={action} onClose={() => setAction(null)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

const leave = (v: Values) => v.kind === "leave";
const permission = (v: Values) => v.kind === "permission";

function RequestDialog({ onClose }: { onClose: () => void }) {
  const types = useQuery<LeaveType[]>("/leave-types");
  return (
    <FormDialog
      title="New request"
      fields={[
        { name: "kind", label: "Kind", type: "select", required: true, options: optionsOf(["leave", "permission"]) },
        { name: "leave_type_id", label: "Leave type", type: "select", required: true, half: true, when: leave, options: optionsFrom(types.data?.filter((t) => t.is_active)) },
        { name: "day_part", label: "Part of the day", type: "select", required: true, half: true, when: leave, options: optionsOf(["full", "morning", "afternoon"]) },
        { name: "permission_type", label: "Type", type: "select", required: true, when: permission, options: optionsOf(PERMISSION_TYPES) },
        { name: "start_date", label: "Date", type: "date", required: true, half: true },
        { name: "end_date", label: "Last day", type: "date", required: true, half: true, when: (v) => leave(v) && v.day_part === "full" },
        { name: "start_time", label: "From", type: "time", required: true, half: true, when: permission },
        { name: "end_time", label: "To", type: "time", required: true, half: true, when: permission },
        { name: "reason", label: "Reason", type: "textarea", required: true },
      ]}
      initial={{ kind: "leave", day_part: "full" }}
      submitLabel="Send request"
      onSubmit={(values) => api.post("/requests", values)}
      onClose={onClose}
    >
      {(values) => (leave(values) ? <LeaveCost values={values} /> : null)}
    </FormDialog>
  );
}

/** How many working days the request takes, before it is sent. */
function LeaveCost({ values }: { values: Values }) {
  const tx = useText();
  const { employeeId } = useAccess();
  const start = String(values.start_date ?? "");
  const end = values.day_part === "full" ? String(values.end_date ?? "") : start;
  const cost = useQuery<{ days: number }>(start && end && end >= start ? "/requests/days" : null, { start_date: start, end_date: end, day_part: String(values.day_part) });
  const balances = useQuery<{ items: { leave_type: { id: string }; remaining: number }[] }>(start ? "/leave-balances" : null, { employee_id: employeeId ?? undefined, year: start.slice(0, 4) });
  const balance = balances.data?.items.find((b) => b.leave_type.id === values.leave_type_id);
  if (!cost.data) return null;
  return (
    <p className="rounded-xl bg-muted px-4 py-3 text-sm" aria-live="polite">
      {tx("Working days")}: <span className="font-medium">{cost.data.days}</span>
      {balance ? <> · {tx("Remaining")}: <span className="font-medium">{balance.remaining}</span></> : null}
    </p>
  );
}
