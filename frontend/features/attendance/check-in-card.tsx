"use client";

import * as React from "react";
import Link from "next/link";
import { LogIn, LogOut, ScanLine } from "lucide-react";

import { ConfirmDialog, Status } from "@/components/shared/kit";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { api, useAction, useQuery } from "@/lib/api/api-client";
import type { AttendanceToday } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { formatMinutes, formatTime } from "@/lib/formatters";
import { useText } from "@/lib/preferences";

/** Today's check-in and check-out of the signed-in person. */
export function CheckInCard() {
  const tx = useText();
  const { data, error } = useQuery<AttendanceToday>("/attendance/today");
  const { pending, run } = useAction();
  const [leaving, setLeaving] = React.useState(false);
  if (error) return <p className="rounded-xl border p-4 text-sm text-muted-foreground">{error}</p>;
  if (!data) return <div aria-busy className="h-28 animate-pulse rounded-xl bg-muted" />;
  const { day, schedule } = data;
  return (
    <section className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border p-4">
      <div className="min-w-0 flex-1 basis-40 text-sm">
        <h2 className="flex items-center gap-3 font-medium">
          {tx("Today")}
          {day ? <Status value={day.status} /> : null}
        </h2>
        <p className="mt-1 text-muted-foreground">
          {data.reason
            ? tx(data.reason)
            : day?.check_in_at
              ? `${tx("In")} ${formatTime(day.check_in_at)}${day.check_out_at ? ` · ${tx("Out")} ${formatTime(day.check_out_at)} · ${formatMinutes(day.worked_minutes)}` : ""}`
              : schedule
                ? `${tx("Working hours")} ${schedule.start_time}–${schedule.end_time}`
                : tx("No work schedule yet.")}
        </p>
      </div>
      {data.qr.enabled && data.next_action ? (
        <Button nativeButton={false} render={<Link href={ROUTES.attendanceScan} />}>
          <ScanLine className="size-4" />
          {tx(data.next_action === "check_in" ? "Scan to check in" : "Scan to check out")}
        </Button>
      ) : null}
      {data.can_check_in ? (
        <Button variant={data.qr.enabled ? "outline" : "default"} disabled={pending} onClick={() => void run(() => api.post("/attendance/check-in"))}>
          {pending ? <Spinner className="size-4" /> : <LogIn className="size-4" />}
          {tx("Check in")}
        </Button>
      ) : null}
      {data.can_check_out ? (
        <Button variant="outline" disabled={pending} onClick={() => setLeaving(true)}>
          <LogOut className="size-4" />
          {tx("Check out")}
        </Button>
      ) : null}
      {leaving ? (
        <ConfirmDialog title="Check out for today?" description="You can check out once a day. Your manager can correct a mistake." confirmLabel="Check out" destructive={false} onConfirm={() => api.post("/attendance/check-out")} onClose={() => setLeaving(false)} />
      ) : null}
    </section>
  );
}
