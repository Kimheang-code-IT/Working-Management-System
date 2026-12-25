"use client";

import { FormDialog, optionsFrom, peopleOptions, useDirectory, type Values } from "@/components/shared/kit";
import { api, useQuery } from "@/lib/api/api-client";
import type { Meeting, MeetingConflict, Page, Project } from "@/lib/api/types";
import { clockIn, formatTime, getRegionFormat, todayIn, zonedIso } from "@/lib/formatters";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

/** Times are entered in the zone the person sees everywhere else in the app. */
function times(values: Values, zone: string) {
  const at = (time: unknown) => (values.date && time ? zonedIso(String(values.date), String(time), zone) : null);
  return { start_at: at(values.start_at), end_at: at(values.end_at) };
}

export function MeetingDialog({ meeting, onClose, onSaved }: { meeting?: Meeting; onClose: () => void; onSaved?: (meeting: Meeting) => void }) {
  const zone = getRegionFormat().timezone;
  const { employeeId, can } = useAccess();
  const organizer = meeting?.organizer.id ?? employeeId;
  const people = peopleOptions(useDirectory().filter((p) => p.id !== organizer));
  const projects = useQuery<Page<Project>>(can("projects.view") ? "/projects" : null, { page_size: 200, sort: "name" });
  const gone = (meeting?.participants ?? []).filter((p) => p.id !== organizer && !people.some((o) => o.value === p.id)).map((p) => ({ value: p.id, label: p.name }));
  return (
    <FormDialog
      wide
      title={meeting ? "Edit meeting" : "New meeting"}
      fields={[
        { name: "title", label: "Title", required: true },
        { name: "date", label: "Date", type: "date", required: true },
        { name: "start_at", label: "Start", type: "time", required: true, half: true },
        { name: "end_at", label: "End", type: "time", required: true, half: true },
        { name: "participant_ids", label: "Participants", type: "multi", options: [...people, ...gone] },
        { name: "location", label: "Location", half: true },
        { name: "url", label: "Meeting link", type: "url", half: true, placeholder: "https://" },
        ...(can("projects.view") ? [{ name: "project_id", label: "Project", type: "select" as const, options: optionsFrom(projects.data?.items, meeting?.project) }] : []),
        { name: "agenda", label: "Agenda", type: "textarea" },
      ]}
      initial={
        meeting
          ? { ...meeting, date: todayIn(zone, new Date(meeting.start_at)), start_at: clockIn(meeting.start_at, zone), end_at: clockIn(meeting.end_at, zone), participant_ids: meeting.participants.filter((p) => p.id !== organizer).map((p) => p.id), project_id: meeting.project?.id }
          : { date: todayIn(zone), participant_ids: [] }
      }
      submitLabel={meeting ? "Save" : "Schedule meeting"}
      onSubmit={async ({ date, ...values }) => {
        const body = { ...values, ...times({ date, ...values }, zone) };
        const saved = meeting ? await api.patch<Meeting>(`/meetings/${meeting.id}`, body) : await api.post<Meeting>("/meetings", body);
        onSaved?.(saved);
      }}
      onClose={onClose}
    >
      {(values) => <Conflicts values={values} zone={zone} organizer={organizer} exclude={meeting?.id} />}
    </FormDialog>
  );
}

/** Warns about people who are already busy; the meeting can still be scheduled. */
function Conflicts({ values, zone, organizer, exclude }: { values: Values; zone: string; organizer: string | null | undefined; exclude?: string }) {
  const tx = useText();
  const { can } = useAccess();
  const { start_at, end_at } = times(values, zone);
  const ids = [organizer, ...((values.participant_ids as string[]) ?? [])].filter(Boolean).join(",");
  const { data } = useQuery<MeetingConflict[]>(can("meetings.create") && start_at && end_at && end_at > start_at ? "/meetings/conflicts" : null, { start_at: start_at ?? "", end_at: end_at ?? "", employee_ids: ids, exclude_id: exclude });
  if (!data?.length) return null;
  return (
    <div role="status" className="rounded-xl bg-amber-500/10 px-4 py-3 text-sm">
      <p className="font-medium">{tx("Some people are already busy")}</p>
      <ul className="mt-1 text-muted-foreground">
        {data.map((c) => <li key={`${c.employee.id}${c.start_at}`}>{c.employee.name}: {tx(c.meeting_title)}, {formatTime(c.start_at)}–{formatTime(c.end_at)}</li>)}
      </ul>
    </div>
  );
}
