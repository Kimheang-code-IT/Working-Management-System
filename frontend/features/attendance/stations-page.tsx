"use client";

import * as React from "react";
import { Plus } from "lucide-react";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { ConfirmDialog, FormDialog, RowMenu, Status, type FormField } from "@/components/shared/kit";
import { ListTable, StackedCell, type ListColumn } from "@/components/shared/list-table";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { AttendanceTabs } from "@/features/attendance/attendance-tabs";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { api, errorMessageOf, refreshQueries, useAction, useQuery } from "@/lib/api/api-client";
import type { AttendanceStation } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { formatDateTime } from "@/lib/formatters";
import { currentPosition } from "@/lib/location";
import { useText } from "@/lib/preferences";
import { showProblem } from "@/lib/problem";

export const POSITION_FIELDS: FormField[] = [
  { name: "latitude", label: "Latitude", type: "number", step: 0.000001, half: true, placeholder: "11.556400" },
  { name: "longitude", label: "Longitude", type: "number", step: 0.000001, half: true, placeholder: "104.928200" },
];

/** Opens the QR screen in a new tab. Its key is after the "#", which browsers never send to a server. */
async function openScreen(station: AttendanceStation) {
  // Opened before waiting: later, browsers block it as a pop-up.
  const tab = window.open("about:blank", "_blank");
  if (!tab) return showProblem("Allow pop-ups for this site to open the QR screen.");
  try {
    const { key } = await api.get<{ key: string }>(`/attendance-stations/${station.id}/display-key`);
    tab.location.href = `${ROUTES.stationScreen}#${key}`;
  } catch (error) {
    tab.close();
    showProblem(errorMessageOf(error));
  }
}

export function StationsPage() {
  const tx = useText();
  const { data, error, loading } = useQuery<AttendanceStation[]>("/attendance-stations");
  const { run } = useAction();
  const [editing, setEditing] = React.useState<AttendanceStation | "new" | null>(null);
  const [asking, setAsking] = React.useState<{ what: "revoke" | "renew"; station: AttendanceStation } | null>(null);
  useLiveRefresh();
  const row = editing === "new" ? null : editing;
  const patch = (s: AttendanceStation, body: object) => void run(() => api.patch(`/attendance-stations/${s.id}`, body));

  const columns: ListColumn<AttendanceStation>[] = [
    { id: "name", header: "Station", className: "max-w-64", cell: (s) => <StackedCell primary={s.name} secondary={s.latitude === null ? tx("No position") : `${s.latitude}, ${s.longitude}`} /> },
    { id: "status", header: "Status", cell: (s) => <Status value={s.status} /> },
    { id: "last", header: "Last scan", className: "hidden sm:table-cell", cell: (s) => (s.last_scan_at ? formatDateTime(s.last_scan_at) : "—") },
  ];

  return (
    <AppPageLayout scroll="fill">
      <div className="flex flex-col">
        <PageHeader title="Attendance" actions={<Button onClick={() => setEditing("new")}><Plus className="size-4" />{tx("New station")}</Button>} />
        <AttendanceTabs current="stations" />
        <ListTable
          rows={data ?? []}
          loading={loading}
          error={error}
          onRetry={refreshQueries}
          density="compact"
          columns={columns}
          rowKey={(s) => s.id}
          rowLabel={(s) => s.name}
          rowActions={(s) => s.status === "revoked" ? null : (
            <RowMenu
              label={s.name}
              items={[
                { label: "Open QR screen", hidden: s.status !== "enabled", onSelect: () => void openScreen(s) },
                { label: "Edit", onSelect: () => setEditing(s) },
                { label: "Use my current position", onSelect: () => void run(async () => { const { latitude, longitude } = await currentPosition(); await api.patch(`/attendance-stations/${s.id}`, { latitude, longitude }); }) },
                { label: s.status === "enabled" ? "Turn off" : "Turn on", onSelect: () => patch(s, { is_enabled: s.status !== "enabled" }) },
                { label: "Replace QR code", onSelect: () => setAsking({ what: "renew", station: s }) },
                { label: "Revoke", destructive: true, onSelect: () => setAsking({ what: "revoke", station: s }) },
              ]}
            />
          )}
          emptyTitle="No stations yet"
          emptyDescription="Add one for each entrance where people scan."
        />
      </div>
      {editing ? (
        <FormDialog
          title={row ? "Edit station" : "New station"}
          fields={[
            { name: "name", label: "Name", required: true, placeholder: "Main entrance" },
            ...POSITION_FIELDS,
            { name: "radius_m", label: "Allowed distance in metres", type: "number", hint: "Empty: the distance from Attendance settings. The position is used when there are several locations." },
          ]}
          initial={row ?? {}}
          onSubmit={(values) => (row ? api.patch(`/attendance-stations/${row.id}`, values) : api.post("/attendance-stations", values))}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {asking?.what === "revoke" ? (
        <ConfirmDialog title="Revoke this station?" description="Its QR codes stop working for good. Attendance that was recorded there is kept." confirmLabel="Revoke" onConfirm={() => api.post(`/attendance-stations/${asking.station.id}/revoke`)} onClose={() => setAsking(null)} />
      ) : null}
      {asking?.what === "renew" ? (
        <ConfirmDialog title="Replace the QR code?" description="Printed codes and open screens of this station stop working. Print the new code or open the screen again." confirmLabel="Replace" onConfirm={() => api.post(`/attendance-stations/${asking.station.id}/renew`)} onClose={() => setAsking(null)} />
      ) : null}
    </AppPageLayout>
  );
}
