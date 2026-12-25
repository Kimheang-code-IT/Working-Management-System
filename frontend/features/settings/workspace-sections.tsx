"use client";

import * as React from "react";
import { BellRing, Building2, CalendarDays, Clock, DatabaseBackup, History, Plane, Plus, QrCode, Send, type LucideIcon } from "lucide-react";

import { ImageRow } from "@/components/settings/image-row";
import { SectionError, SectionSkeleton, SettingGroup, SettingRow } from "@/components/settings/shared";
import { ConfirmDialog, FilterSelect, FormDialog, RowMenu } from "@/components/shared/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { AttendanceRules } from "@/features/settings/attendance-rules";
import { AuditTab } from "@/features/settings/audit-tab";
import { BackupSection } from "@/features/settings/backup-section";
import { TelegramSection } from "@/features/settings/telegram-section";
import { useWorkspaceSettings } from "@/features/settings/use-workspace-settings";
import { api, refreshQueries, useQuery } from "@/lib/api/api-client";
import type { Holiday, LeaveType, ModuleKey, NotificationType, WorkSchedule } from "@/lib/api/types";
import { formatDay } from "@/lib/formatters";
import { MODULE_LABEL, NOTIFICATION_LABEL, WEEKDAYS } from "@/lib/labels";
import { useText } from "@/lib/preferences";
import { TIME_ZONES } from "@/lib/preferences-schema";
import { useAccess } from "@/lib/session";

/** The part of the settings dialog that applies to everyone. One of the permissions is enough; `fill` sections scroll by themselves. */
export const WORKSPACE_SECTIONS: { id: string; label: string; icon: LucideIcon; permission: string | string[]; fill?: boolean; content: React.ReactNode }[] = [
  { id: "general", label: "General", icon: Building2, permission: "settings.view", content: <General /> },
  { id: "schedule", label: "Work schedule", icon: Clock, permission: "settings.view", content: <Schedule /> },
  { id: "attendance", label: "Attendance", icon: QrCode, permission: "settings.view", content: <AttendanceRules /> },
  { id: "holidays", label: "Holidays", icon: CalendarDays, permission: "settings.view", content: <Holidays /> },
  { id: "leave", label: "Leave types", icon: Plane, permission: "settings.view", content: <LeaveTypes /> },
  { id: "workspace-notifications", label: "Workspace notifications", icon: BellRing, permission: "settings.view", content: <Notifications /> },
  { id: "telegram", label: "Telegram Integration", icon: Send, permission: ["telegram.manage", "telegram.events", "telegram.logs"], fill: true, content: <TelegramSection /> },
  { id: "backup", label: "Backup & Restore", icon: DatabaseBackup, permission: "backups.view", fill: true, content: <BackupSection /> },
  { id: "audit", label: "Audit history", icon: History, permission: "audit.view", fill: true, content: <AuditTab /> },
];

function General() {
  const tx = useText();
  const { data, error, save, change, locked, manage } = useWorkspaceSettings();
  const [renaming, setRenaming] = React.useState(false);
  if (error) return <SectionError message={error} onRetry={refreshQueries} />;
  if (!data) return <SectionSkeleton />;
  return (
    <>
      {manage ? <ImageRow image={data.logo_url} fallback={data.name.charAt(0)} title={tx("Logo")} onChange={(logo_url) => save({ logo_url })} /> : null}
      <SettingGroup title={tx("Company")}>
        <SettingRow label={tx("Name")}>
          <span className="text-sm">{data.name}</span>
          {manage ? <Button size="sm" variant="outline" onClick={() => setRenaming(true)}>{tx("Edit")}</Button> : null}
        </SettingRow>
        <SettingRow label={tx("Time zone")} description={tx("Decides which day a check-in belongs to.")}>
          {locked ? <span className="text-sm">{data.timezone}</span> : <FilterSelect label="Time zone" allLabel={null} value={data.timezone} options={[...new Set([data.timezone, ...TIME_ZONES])].map((z) => ({ value: z, label: z }))} onChange={(timezone) => change({ timezone })} />}
        </SettingRow>
        <SettingRow label={tx("Language for new people")} description={tx("Everyone can choose their own.")}>
          {locked ? <span className="text-sm">{data.locale === "km" ? "ភាសាខ្មែរ" : "English"}</span> : <FilterSelect label="Language" allLabel={null} value={data.locale} options={[{ value: "en", label: "English" }, { value: "km", label: "ភាសាខ្មែរ" }]} onChange={(locale) => change({ locale })} />}
        </SettingRow>
      </SettingGroup>
      <SettingGroup title={tx("Modules")}>
        {(Object.keys(data.modules) as ModuleKey[]).map((key) => (
          <SettingRow key={key} label={tx(MODULE_LABEL[key])} htmlFor={`module-${key}`} description={key === "attendance" ? tx("Leave & Permission needs Attendance.") : undefined}>
            <Switch id={`module-${key}`} checked={data.modules[key]} disabled={locked} onCheckedChange={(on) => change({ modules: { [key]: on } })} />
          </SettingRow>
        ))}
      </SettingGroup>
      <p className="text-sm text-muted-foreground">{tx("Turning a module off hides it for everyone. Its records are kept.")}</p>
      {renaming ? <FormDialog title="Company name" fields={[{ name: "name", label: "Name", required: true }]} initial={{ name: data.name }} onSubmit={save} onClose={() => setRenaming(false)} /> : null}
    </>
  );
}

function Notifications() {
  const tx = useText();
  const { data, error, change, locked } = useWorkspaceSettings();
  if (error) return <SectionError message={error} onRetry={refreshQueries} />;
  if (!data) return <SectionSkeleton rows={7} />;
  return (
    <>
      <p className="text-sm text-muted-foreground">{tx("What the workspace sends at all. People can turn off more for themselves.")}</p>
      <SettingGroup>
        {(Object.keys(data.notifications) as NotificationType[]).map((type) => (
          <SettingRow key={type} label={tx(NOTIFICATION_LABEL[type].label)} description={tx(NOTIFICATION_LABEL[type].hint)} htmlFor={`workspace-${type}`}>
            <Switch id={`workspace-${type}`} checked={data.notifications[type]} disabled={locked} onCheckedChange={(on) => change({ notifications: { [type]: on } })} />
          </SettingRow>
        ))}
      </SettingGroup>
    </>
  );
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  const tx = useText();
  const { can } = useAccess();
  return can("settings.manage") ? <div className="flex justify-end"><Button onClick={onClick}><Plus className="size-4" />{tx(label)}</Button></div> : null;
}
const Nothing = ({ children }: { children: string }) => <p className="py-6 text-center text-sm text-muted-foreground">{useText()(children)}</p>;

function Schedule() {
  const tx = useText();
  const { data, error } = useQuery<WorkSchedule[]>("/work-schedules");
  const [adding, setAdding] = React.useState(false);
  if (error) return <SectionError message={error} onRetry={refreshQueries} />;
  if (!data) return <SectionSkeleton rows={2} />;
  const latest = data[0];
  return (
    <>
      <p className="text-sm text-muted-foreground">{tx("A new schedule counts from its start date. Earlier attendance keeps its own hours.")}</p>
      <AddButton label="New schedule" onClick={() => setAdding(true)} />
      <SettingGroup>
        {data.map((s) => (
          <SettingRow
            key={s.id}
            label={`${tx("From")} ${formatDay(s.effective_from)}`}
            description={`${s.work_days.map((d) => tx(WEEKDAYS[d - 1])).join(", ")}${s.break_start ? ` · ${tx("Break")} ${s.break_start}–${s.break_end}` : ""} · ${tx("Minutes allowed late")}: ${s.grace_minutes}`}
          >
            <span className="text-sm tabular-nums">{s.start_time}–{s.end_time}</span>
          </SettingRow>
        ))}
        {data.length ? null : <Nothing>No work schedule yet.</Nothing>}
      </SettingGroup>
      {adding ? (
        <FormDialog
          title="New schedule"
          fields={[
            { name: "effective_from", label: "Start date", type: "date", required: true },
            { name: "start_time", label: "Work starts", type: "time", required: true, half: true },
            { name: "end_time", label: "Work ends", type: "time", required: true, half: true },
            { name: "break_start", label: "Break starts", type: "time", half: true },
            { name: "break_end", label: "Break ends", type: "time", half: true },
            { name: "work_days", label: "Working days", type: "multi", options: WEEKDAYS.map((d, i) => ({ value: String(i + 1), label: d })) },
            { name: "grace_minutes", label: "Minutes allowed late", type: "number", required: true },
          ]}
          initial={latest ? { ...latest, effective_from: "", work_days: latest.work_days.map(String) } : { work_days: ["1", "2", "3", "4", "5"], grace_minutes: 10 }}
          onSubmit={(values) => api.post("/work-schedules", { ...values, work_days: (values.work_days as string[]).map(Number) })}
          onClose={() => setAdding(false)}
        />
      ) : null}
    </>
  );
}

function Holidays() {
  const { can } = useAccess();
  const { data, error } = useQuery<Holiday[]>("/holidays");
  const [editing, setEditing] = React.useState<Holiday | "new" | null>(null);
  const [removing, setRemoving] = React.useState<Holiday | null>(null);
  if (error) return <SectionError message={error} onRetry={refreshQueries} />;
  if (!data) return <SectionSkeleton />;
  const row = editing === "new" ? null : editing;
  return (
    <>
      <AddButton label="New holiday" onClick={() => setEditing("new")} />
      <SettingGroup>
        {data.map((h) => (
          <SettingRow key={h.id} label={h.name}>
            <span className="text-sm text-muted-foreground">{formatDay(h.date)}</span>
            {can("settings.manage") ? <RowMenu label={h.name} items={[{ label: "Edit", onSelect: () => setEditing(h) }, { label: "Delete", destructive: true, onSelect: () => setRemoving(h) }]} /> : null}
          </SettingRow>
        ))}
        {data.length ? null : <Nothing>No holidays yet.</Nothing>}
      </SettingGroup>
      {editing ? (
        <FormDialog
          title={row ? "Edit holiday" : "New holiday"}
          fields={[{ name: "name", label: "Name", required: true }, { name: "date", label: "Date", type: "date", required: true }]}
          initial={row ?? {}}
          onSubmit={(values) => (row ? api.patch(`/holidays/${row.id}`, values) : api.post("/holidays", values))}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {removing ? <ConfirmDialog title="Delete this holiday?" description="The date becomes a normal day, also for attendance that is already recorded." confirmLabel="Delete" onConfirm={() => api.delete(`/holidays/${removing.id}`)} onClose={() => setRemoving(null)} /> : null}
    </>
  );
}

function LeaveTypes() {
  const tx = useText();
  const { can } = useAccess();
  const { data, error } = useQuery<LeaveType[]>("/leave-types");
  const [editing, setEditing] = React.useState<LeaveType | "new" | null>(null);
  if (error) return <SectionError message={error} onRetry={refreshQueries} />;
  if (!data) return <SectionSkeleton />;
  const row = editing === "new" ? null : editing;
  return (
    <>
      <AddButton label="New leave type" onClick={() => setEditing("new")} />
      <SettingGroup>
        {data.map((t) => (
          <SettingRow
            key={t.id}
            label={t.name}
            badge={t.is_active ? null : <Badge variant="secondary">{tx("Inactive")}</Badge>}
            description={`${tx(t.is_paid ? "Paid" : "Unpaid")} · ${t.track_balance ? `${t.days_per_year} ${tx("days a year")}` : tx("No limit")}`}
          >
            {can("settings.manage") ? <Button size="sm" variant="outline" aria-label={`${tx("Edit")}: ${t.name}`} onClick={() => setEditing(t)}>{tx("Edit")}</Button> : null}
          </SettingRow>
        ))}
        {data.length ? null : <Nothing>No leave types yet.</Nothing>}
      </SettingGroup>
      {editing ? (
        <FormDialog
          title={row ? "Edit leave type" : "New leave type"}
          fields={[
            { name: "name", label: "Name", required: true },
            { name: "is_paid", label: "Paid leave", type: "switch" },
            { name: "track_balance", label: "Limited to a number of days a year", type: "switch" },
            { name: "days_per_year", label: "Days a year", type: "number", step: 0.5, required: true, when: (v) => !!v.track_balance, hint: "For new balances. Existing ones are changed under Leave balances." },
            { name: "is_active", label: "Can be requested", type: "switch" },
          ]}
          initial={row ?? { is_paid: true, track_balance: true, is_active: true }}
          onSubmit={(values) => (row ? api.patch(`/leave-types/${row.id}`, values) : api.post("/leave-types", values))}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  );
}
