"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { ConfirmDialog, FormDialog, RowMenu } from "@/components/shared/kit";
import { Button } from "@/components/ui/button";
import { MeetingDialog } from "@/features/meetings/meeting-dialog";
import { api, useAction } from "@/lib/api/api-client";
import type { Meeting } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

/** What can be done with a meeting: "…" in the list, or buttons and "…" on its own page. */
export function MeetingActions({ meeting: m, row, onDeleted }: { meeting: Meeting; row?: boolean; onDeleted?: () => void }) {
  const tx = useText();
  const router = useRouter();
  const { can } = useAccess();
  const { run } = useAction();
  const [dialog, setDialog] = React.useState<"edit" | "minutes" | "cancel" | "delete" | null>(null);
  const url = `/meetings/${m.id}`;
  const close = () => setDialog(null);
  const setStatus = (status: string) => api.patch(url, { status });
  const scheduled = m.can_edit && m.status === "scheduled";
  const minutes = m.can_edit && m.status !== "cancelled";
  const minutesLabel = m.minutes || m.decisions ? "Edit minutes" : "Record minutes";
  return (
    <>
      {minutes && !row ? <Button onClick={() => setDialog("minutes")}>{tx(minutesLabel)}</Button> : null}
      {scheduled && !row ? <Button variant="outline" onClick={() => setDialog("edit")}>{tx("Edit")}</Button> : null}
      <RowMenu
        label={m.title}
        items={[
          { label: "Open", hidden: !row, onSelect: () => router.push(ROUTES.meeting(m.id)) },
          { label: "Edit", hidden: !row || !scheduled, onSelect: () => setDialog("edit") },
          { label: minutesLabel, hidden: !row || !minutes, onSelect: () => setDialog("minutes") },
          { label: "Mark as completed", hidden: !scheduled, onSelect: () => void run(() => setStatus("completed")) },
          { label: "Cancel meeting", hidden: !scheduled, onSelect: () => setDialog("cancel") },
          { label: "Schedule again", hidden: !m.can_edit || m.status !== "cancelled", onSelect: () => void run(() => setStatus("scheduled")) },
          { label: "Delete", destructive: true, hidden: !m.can_edit || !can("meetings.delete") || m.status === "completed", onSelect: () => setDialog("delete") },
        ]}
      />
      {dialog === "edit" ? <MeetingDialog meeting={m} onClose={close} /> : null}
      {dialog === "minutes" ? (
        <FormDialog wide title="Minutes" description={m.title} fields={[{ name: "minutes", label: "Minutes", type: "textarea" }, { name: "decisions", label: "Decisions", type: "textarea" }]} initial={{ minutes: m.minutes, decisions: m.decisions }} onSubmit={(values) => api.patch(url, values)} onClose={close} />
      ) : null}
      {dialog === "cancel" ? <ConfirmDialog title="Cancel this meeting?" description="Everyone invited is told that it won't take place." confirmLabel="Cancel meeting" onConfirm={() => setStatus("cancelled")} onClose={close} /> : null}
      {dialog === "delete" ? (
        <ConfirmDialog
          title="Delete this meeting?"
          description="Its agenda and action items are deleted for everyone. This can't be undone."
          confirmLabel="Delete meeting"
          onConfirm={async () => {
            await api.delete(url);
            onDeleted?.();
          }}
          onClose={close}
        />
      ) : null}
    </>
  );
}
