"use client";

import * as React from "react";

import { SectionError, SectionSkeleton, SettingGroup, SettingRow } from "@/components/settings/shared";
import { FilterSelect, FormDialog } from "@/components/shared/kit";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { POSITION_FIELDS } from "@/features/attendance/stations-page";
import { useWorkspaceSettings } from "@/features/settings/use-workspace-settings";
import { refreshQueries, useAction } from "@/lib/api/api-client";
import type { AttendanceSettings } from "@/lib/api/types";
import { currentPosition } from "@/lib/location";
import { useText } from "@/lib/preferences";

const MODES = [{ value: "dynamic", label: "Changes by itself" }, { value: "static", label: "Printed" }];
const INTERVALS = [15, 30, 60, 120, 300];

/** How attendance is taken. Working days, hours, break and lateness are under "Work schedule". */
export function AttendanceRules() {
  const tx = useText();
  const { data, error, save, locked, manage } = useWorkspaceSettings();
  const { pending, run } = useAction();
  const [editing, setEditing] = React.useState(false);
  if (error) return <SectionError message={error} onRetry={refreshQueries} />;
  if (!data) return <SectionSkeleton />;
  const a = data.attendance;
  const off = locked || pending;
  const change = (patch: Partial<AttendanceSettings>) => void run(() => save({ attendance: patch }));

  const toggle = (key: "qr_enabled" | "qr_required" | "gps_required" | "multiple_locations" | "allow_corrections", label: string, description: string, disabled = false) => (
    <SettingRow label={tx(label)} description={tx(description)} htmlFor={key}>
      {/* Without QR codes nothing can require them. */}
      <Switch id={key} checked={a[key]} disabled={off || disabled} onCheckedChange={(on) => change(key === "qr_enabled" && !on ? { qr_enabled: false, qr_required: false } : { [key]: on })} />
    </SettingRow>
  );

  return (
    <>
      <SettingGroup title={tx("QR code")}>
        {toggle("qr_enabled", "QR attendance", "People scan a code at the entrance with their phone.")}
        {toggle("qr_required", "Only with a QR code", "Turns off the check-in and check-out buttons.", !a.qr_enabled)}
        <SettingRow label={tx("Kind of code")} description={tx("A code that changes can't be shared as a photo for long. A printed one works until you replace it.")}>
          {off ? <span className="text-sm">{tx(MODES.find((m) => m.value === a.qr_mode)!.label)}</span> : <FilterSelect label="Code" allLabel={null} value={a.qr_mode} options={MODES} onChange={(v) => change({ qr_mode: v as AttendanceSettings["qr_mode"] })} />}
        </SettingRow>
        {a.qr_mode === "dynamic" ? (
          <SettingRow label={tx("A code works for")}>
            {off ? <span className="text-sm">{a.qr_interval_seconds} {tx("seconds")}</span> : <FilterSelect label="Time" allLabel={null} value={a.qr_interval_seconds} options={[...new Set([...INTERVALS, a.qr_interval_seconds])].sort((x, y) => x - y).map((n) => ({ value: String(n), label: `${n} ${tx("seconds")}` }))} onChange={(v) => change({ qr_interval_seconds: Number(v) })} />}
          </SettingRow>
        ) : null}
      </SettingGroup>
      <SettingGroup title={tx("Location")}>
        {toggle("gps_required", "Check the location", "A scan only counts near the office. Makes cheating harder, but isn't proof: phones can report a false position.")}
        {toggle("multiple_locations", "Several locations", "Every QR station uses its own position.")}
        {a.multiple_locations ? null : (
          <SettingRow label={tx("Office position")} description={a.latitude === null ? tx("No position") : `${a.latitude}, ${a.longitude}`}>
            {manage ? (
              <>
                <Button size="sm" variant="outline" disabled={off} onClick={() => void run(async () => { const { latitude, longitude } = await currentPosition(); await save({ attendance: { latitude, longitude } }); })}>{tx("Use my current position")}</Button>
                <Button size="sm" variant="outline" disabled={off} aria-label={`${tx("Edit")}: ${tx("Office position")}`} onClick={() => setEditing(true)}>{tx("Edit")}</Button>
              </>
            ) : null}
          </SettingRow>
        )}
        <SettingRow label={tx("Allowed distance")}>
          <span className="text-sm tabular-nums">{a.radius_m} m</span>
          {manage && a.multiple_locations ? <Button size="sm" variant="outline" disabled={off} aria-label={`${tx("Edit")}: ${tx("Allowed distance")}`} onClick={() => setEditing(true)}>{tx("Edit")}</Button> : null}
        </SettingRow>
      </SettingGroup>
      <SettingGroup title={tx("Corrections")}>
        {toggle("allow_corrections", "Allow corrections", "People with the permission can change recorded times. A reason is always kept.")}
      </SettingGroup>
      <p className="text-sm text-muted-foreground">{tx("Working days, hours, break and minutes allowed late are under Work schedule.")}</p>
      {editing ? (
        <FormDialog
          title={a.multiple_locations ? "Allowed distance" : "Office position"}
          fields={[...(a.multiple_locations ? [] : POSITION_FIELDS), { name: "radius_m", label: "Allowed distance in metres", type: "number", required: true, hint: "From 20 to 5000. Phones are often 10 to 50 metres off." }]}
          initial={a}
          onSubmit={(attendance) => save({ attendance })}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </>
  );
}
