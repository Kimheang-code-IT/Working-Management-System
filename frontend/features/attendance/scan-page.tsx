"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CircleAlert, CircleCheck, LogIn, LogOut, ScanLine } from "lucide-react";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { Details, Status } from "@/components/shared/kit";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState, LoadingState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { AttendanceTabs } from "@/features/attendance/attendance-tabs";
import { Camera } from "@/features/attendance/camera";
import { codeFrom } from "@/features/attendance/qr-code";
import { api, errorCodeOf, errorMessageOf, refreshQueries, useQuery } from "@/lib/api/api-client";
import { ApiHttpError } from "@/lib/api/http-client";
import type { AttendanceAction, AttendanceDay, AttendanceToday, ScanResult } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { formatMinutes, formatTime } from "@/lib/formatters";
import { currentPosition } from "@/lib/location";
import { useText } from "@/lib/preferences";

type Position = Awaited<ReturnType<typeof currentPosition>>;
type Attempt = { code: string; action: AttendanceAction; request_id: string } & Partial<Position>;
type Step =
  | { name: "ready" }
  | { name: "camera"; action: AttendanceAction }
  | { name: "sending" }
  | { name: "done"; result: ScanResult }
  /** `retry` is set when the answer was lost: sending the same attempt again can't count twice. */
  | { name: "problem"; message: string; retry?: Attempt };

const LABEL: Record<AttendanceAction, string> = { check_in: "Check in", check_out: "Check out" };

export function ScanPage() {
  return (
    <AppPageLayout>
      <div className="flex flex-col">
        <PageHeader title="Attendance" />
        <AttendanceTabs current="scan" />
        <Scan />
      </div>
    </AppPageLayout>
  );
}

/**
 * The button says whether the next scan checks in or out, and one tap allows one scan. So holding the phone at the code
 * for longer, or scanning twice by accident, never checks anyone out.
 */
function Scan() {
  const tx = useText();
  const router = useRouter();
  const { data, error } = useQuery<AttendanceToday>("/attendance/today");
  // Set when the phone's own camera app opened the code's address.
  const linked = useSearchParams().get("code");
  const [step, setStep] = React.useState<Step>({ name: "ready" });
  const located = React.useRef<Promise<Position | null>>(Promise.resolve(null));

  if (error) return <ErrorState message={error} action={<Button variant="outline" onClick={refreshQueries}>{tx("Try again")}</Button>} />;
  if (!data) return <LoadingState />;
  const { next_action: next, qr, day } = data;

  const send = async (attempt: Attempt) => {
    setStep({ name: "sending" });
    try {
      const result = await api.post<ScanResult>("/attendance/scan", attempt);
      navigator.vibrate?.(100);
      setStep({ name: "done", result });
    } catch (failure) {
      const lost = !(failure instanceof ApiHttpError) || failure.status === 0 || failure.status >= 500;
      setStep({ name: "problem", message: errorMessageOf(failure), retry: lost && errorCodeOf(failure) !== "api_not_configured" ? attempt : undefined });
      // What comes next may have changed on another device.
      if (!lost) refreshQueries();
    }
    // The code is used up; reloading the page must not offer it again.
    if (linked) router.replace(ROUTES.attendanceScan);
  };

  const submit = async (text: string, action: AttendanceAction) => {
    setStep({ name: "sending" });
    try {
      const position = await located.current;
      await send({ code: codeFrom(text), action, request_id: crypto.randomUUID(), ...position });
    } catch (failure) {
      setStep({ name: "problem", message: errorMessageOf(failure) });
    }
  };

  const begin = (action: AttendanceAction) => {
    // Found while the camera is on, so a code on a screen doesn't expire meanwhile.
    located.current = qr.gps_required ? currentPosition() : Promise.resolve(null);
    located.current.catch(() => undefined); // reported by submit()
    if (linked) void submit(linked, action);
    else setStep({ name: "camera", action });
  };

  return (
    <div className="mx-auto flex w-full max-w-sm flex-col gap-5 pb-6" aria-live="polite">
      {step.name === "done" ? (
        <>
          <div className="flex flex-col items-center gap-2 pt-4 text-center">
            <CircleCheck className="size-14 text-emerald-600 dark:text-emerald-400" aria-hidden />
            <h2 className="text-lg font-medium">{tx(step.result.action === "check_in" ? "You are checked in" : "You are checked out")}</h2>
            <p className="text-3xl font-medium tabular-nums">{formatTime((step.result.action === "check_in" ? step.result.day.check_in_at : step.result.day.check_out_at) ?? "")}</p>
            <p className="text-sm text-muted-foreground">{step.result.station}</p>
          </div>
          <TodayDetails day={step.result.day} />
          <Button variant="outline" nativeButton={false} render={<Link href={ROUTES.attendance} />}>{tx("My attendance")}</Button>
        </>
      ) : step.name === "sending" ? (
        <div className="flex flex-col items-center gap-3 py-16 text-sm text-muted-foreground"><Spinner className="size-6" />{tx("Checking…")}</div>
      ) : step.name === "camera" ? (
        <>
          <p className="text-center font-medium">{tx(step.action === "check_in" ? "This scan checks you in" : "This scan checks you out")}</p>
          <Camera onCode={(text) => void submit(text, step.action)} onError={(message) => setStep({ name: "problem", message })} />
          <p className="text-center text-sm text-muted-foreground">{tx("Point the camera at the QR code at the entrance.")}</p>
          <Button variant="outline" onClick={() => setStep({ name: "ready" })}>{tx("Cancel")}</Button>
        </>
      ) : step.name === "problem" ? (
        <div role="alert" className="flex flex-col items-center gap-3 py-6 text-center">
          <CircleAlert className="size-12 text-destructive" aria-hidden />
          <p>{tx(step.message)}</p>
          <Button className="w-full" onClick={() => (step.retry ? void send(step.retry) : setStep({ name: "ready" }))}>{tx("Try again")}</Button>
        </div>
      ) : (
        <>
          {!qr.enabled ? <Note>{tx("QR attendance is turned off.")}</Note> : next ? (
            <div className="flex flex-col gap-3">
              <p className="text-center text-sm text-muted-foreground">
                {tx(next === "check_in" ? "You haven't checked in yet today." : "You are at work. Scan again when you leave.")}
              </p>
              <Button size="lg" className="h-14 w-full text-base" onClick={() => begin(next)}>
                {linked ? next === "check_in" ? <LogIn className="size-5" /> : <LogOut className="size-5" /> : <ScanLine className="size-5" />}
                {tx(linked ? LABEL[next] : next === "check_in" ? "Scan to check in" : "Scan to check out")}
              </Button>
              {qr.gps_required ? <p className="text-center text-xs text-muted-foreground">{tx("Your location is checked once, when you scan. Only the distance to the office is kept.")}</p> : null}
            </div>
          ) : <Note>{tx(data.reason ?? (day?.check_out_at ? "You are done for today." : "You can't check in with this account."))}</Note>}
          {day ? <TodayDetails day={day} /> : null}
        </>
      )}
    </div>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => <p className="py-6 text-center text-muted-foreground">{children}</p>;

function TodayDetails({ day }: { day: AttendanceDay }) {
  return (
    <section className="rounded-xl border p-4 [&_dl]:grid-cols-2">
      <Details
        items={[
          ["Check-in", day.check_in_at ? formatTime(day.check_in_at) : "—"],
          ["Check-out", day.check_out_at ? formatTime(day.check_out_at) : "—"],
          ["Worked", day.check_out_at ? formatMinutes(day.worked_minutes) : "—"],
          ["Status", <Status key="s" value={day.status} />],
        ]}
      />
    </section>
  );
}
