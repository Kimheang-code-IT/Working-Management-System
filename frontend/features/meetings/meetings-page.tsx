"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { DateFilter, FilterSelect, ListToolbar, Status, useList } from "@/components/shared/kit";
import { ListTable, StackedCell, type ListColumn } from "@/components/shared/list-table";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { MeetingActions } from "@/features/meetings/meeting-actions";
import { MeetingDialog } from "@/features/meetings/meeting-dialog";
import type { Meeting } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { formatDateTime, formatTime } from "@/lib/formatters";
import { MEETING_STATUSES, optionsOf } from "@/lib/labels";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

const COLUMNS: ListColumn<Meeting>[] = [
  { id: "title", header: "Meeting", sortable: true, className: "max-w-72", cell: (m) => <StackedCell primary={<span className="font-medium">{m.title}</span>} secondary={m.project?.name ?? m.location ?? ""} /> },
  { id: "start_at", header: "Time", sortable: true, cell: (m) => <span className="whitespace-nowrap">{formatDateTime(m.start_at)}–{formatTime(m.end_at)}</span> },
  { id: "organizer", header: "Organizer", sortable: true, className: "hidden md:table-cell", cell: (m) => m.organizer.name },
  { id: "participants", header: "Participants", className: "hidden lg:table-cell", cell: (m) => m.participants.length },
  { id: "status", header: "Status", sortable: true, className: "hidden sm:table-cell", cell: (m) => <Status value={m.status} /> },
];

export function MeetingsPage() {
  const tx = useText();
  const router = useRouter();
  const { can, employeeId } = useAccess();
  const list = useList<Meeting>("/meetings", { sort: "-start_at" });
  const [creating, setCreating] = React.useState(false);
  return (
    <AppPageLayout scroll="fill">
      <div className="flex flex-col">
        <PageHeader
          title="Meetings"
          actions={can("meetings.create") && employeeId ? <Button onClick={() => setCreating(true)}><Plus className="size-4" />{tx("New meeting")}</Button> : null}
        />
        <ListToolbar list={list} placeholder="Search meetings">
          <FilterSelect label="Status" value={list.filters.status} options={optionsOf(MEETING_STATUSES)} onChange={(v) => list.setFilter("status", v)} />
          <DateFilter label="From" value={list.filters.date_from} onChange={(v) => list.setFilter("date_from", v)} />
          <DateFilter label="To" value={list.filters.date_to} onChange={(v) => list.setFilter("date_to", v)} />
        </ListToolbar>
        <ListTable
          {...list.table}
          columns={COLUMNS}
          rowKey={(m) => m.id}
          rowLabel={(m) => m.title}
          onRowClick={(m) => router.push(ROUTES.meeting(m.id))}
          rowActions={(m) => <MeetingActions meeting={m} row />}
          emptyTitle={list.filtered ? "No meetings match" : "No meetings yet"}
          emptyDescription={list.filtered ? "Try another search or filter." : "Meetings you organize or are invited to appear here."}
        />
      </div>
      {creating ? <MeetingDialog onClose={() => setCreating(false)} onSaved={(m) => router.push(ROUTES.meeting(m.id))} /> : null}
    </AppPageLayout>
  );
}
