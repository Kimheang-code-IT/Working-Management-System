"use client";

import * as React from "react";

import { DateFilter, Details, FilterSelect, ListToolbar, useList } from "@/components/shared/kit";
import { ListTable, StackedCell, type ListColumn } from "@/components/shared/list-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { AuditEntry } from "@/lib/api/types";
import { formatDateTime } from "@/lib/formatters";
import { useText } from "@/lib/preferences";

const TYPES = ["user", "role", "employee", "department", "position", "project", "task", "attendance", "station", "request", "leave_type", "leave_balance", "document", "folder", "meeting", "report", "settings", "schedule", "holiday", "telegram", "backup"];
/** "leave_type" → "Leave type" */
const readable = (value: string) => value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, " ");

/** Who did what and when. Entries can't be changed. */
export function AuditTab() {
  const tx = useText();
  const list = useList<AuditEntry>("/audit-logs", { sort: "-created_at" });
  const [open, setOpen] = React.useState<AuditEntry | null>(null);
  const columns: ListColumn<AuditEntry>[] = [
    { id: "created_at", header: "Time", sortable: true, cell: (a) => <span className="whitespace-nowrap">{formatDateTime(a.created_at)}</span> },
    { id: "actor", header: "Person", sortable: true, className: "hidden sm:table-cell", cell: (a) => a.actor },
    { id: "action", header: "Action", sortable: true, cell: (a) => tx(readable(a.action)) },
    { id: "entity_label", header: "Record", className: "max-w-72", cell: (a) => <StackedCell primary={a.entity_label} secondary={tx(readable(a.entity_type))} /> },
  ];
  return (
    <>
      <ListToolbar list={list} placeholder="Search people and records">
        <FilterSelect label="Type" value={list.filters.entity_type} options={TYPES.map((t) => ({ value: t, label: readable(t) }))} onChange={(v) => list.setFilter("entity_type", v)} />
        <DateFilter label="From" value={list.filters.date_from} onChange={(v) => list.setFilter("date_from", v)} />
        <DateFilter label="To" value={list.filters.date_to} onChange={(v) => list.setFilter("date_to", v)} />
      </ListToolbar>
      <ListTable {...list.table} columns={columns} rowKey={(a) => a.id} rowLabel={(a) => a.entity_label} onRowClick={setOpen} emptyTitle="Nothing recorded" emptyDescription="No entries match these filters." />
      {open ? (
        <Dialog open onOpenChange={(next) => !next && setOpen(null)}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>{open.entity_label}</DialogTitle>
              <DialogDescription>{tx(readable(open.action))} · {open.actor} · {formatDateTime(open.created_at)}</DialogDescription>
            </DialogHeader>
            {open.reason ? <Details items={[["Reason", open.reason]]} /> : null}
            {Object.keys(open.changes ?? {}).length ? (
              <ul className="flex max-h-72 flex-col gap-3 overflow-y-auto">
                {Object.entries(open.changes!).map(([field, [before, after]]) => (
                  <li key={field}>
                    <span className="block text-xs text-muted-foreground">{tx(readable(field))}</span>
                    <span className="break-words">{before ?? "—"} → {after ?? "—"}</span>
                  </li>
                ))}
              </ul>
            ) : open.reason ? null : <p className="text-muted-foreground">{tx("No further details.")}</p>}
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
