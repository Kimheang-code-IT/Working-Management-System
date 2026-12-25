"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { ProgressBar, Status } from "@/components/shared/kit";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState, LoadingState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { CheckInCard } from "@/features/attendance/check-in-card";
import { AttendanceChart } from "@/features/dashboard/attendance-chart";
import { OverdueBadge } from "@/features/projects/projects-page";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { refreshQueries, useQuery } from "@/lib/api/api-client";
import type { Dashboard } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { formatDateTime, formatDay, formatRelative } from "@/lib/formatters";
import { useText } from "@/lib/preferences";
import { useAccess, useSession } from "@/lib/session";

const ACTIONS: Record<string, string> = {
  create: "created", update: "updated", delete: "deleted", approve: "approved", reject: "rejected", cancel: "cancelled", correct: "corrected", adjust: "adjusted",
  archive: "archived", unarchive: "restored", restore: "restored", trash: "moved to trash", upload: "uploaded", share: "shared", attach: "attached a document to",
  detach: "removed a document from", export: "exported", complete: "completed", reopen: "reopened", change_password: "changed the password of", reset_password: "reset the password of",
  revoke: "revoked", renew: "replaced the QR code of",
};

export function DashboardPage() {
  const tx = useText();
  const { session } = useSession();
  const { scope, employeeId, can } = useAccess();
  const { data, error } = useQuery<Dashboard>("/dashboard");
  useLiveRefresh(30);

  if (error) return <AppPageLayout><ErrorState message={error} action={<Button variant="outline" onClick={refreshQueries}>{tx("Try again")}</Button>} /></AppPageLayout>;
  if (!data) return <AppPageLayout><LoadingState /></AppPageLayout>;
  const { projects, tasks, attendance, requests, meetings, activity } = data;
  // One person's own week isn't worth a chart; the check-in card covers it.
  const team = attendance && scope("attendance.view") !== "own" ? attendance : null;

  return (
    <AppPageLayout>
      <div className="@container w-full">
        <PageHeader title={`${tx("Hello")}, ${session?.user.name ?? ""}`} />
        {/* First, because on a phone this is what most people come for. */}
        {employeeId && can("attendance.create") ? <div className="mb-3"><CheckInCard /></div> : null}
        <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
          {projects ? <Stat label="Active projects" value={projects.active} note={projects.overdue ? `${projects.overdue} ${tx("overdue")}` : undefined} href={ROUTES.projects} /> : null}
          {tasks ? <Stat label="Open tasks" value={tasks.open} note={tasks.overdue ? `${tasks.overdue} ${tx("overdue")}` : undefined} href={ROUTES.tasks} /> : null}
          {team ? <Stat label="Checked in today" value={`${team.present}/${team.expected}`} note={team.on_leave ? `${team.on_leave} ${tx("on leave")}` : undefined} href={ROUTES.attendanceRecords} /> : null}
          {requests ? <Stat label="Pending requests" value={requests.pending} href={ROUTES.requests} /> : null}
          {meetings && !team ? <Stat label="Meetings today" value={meetings.today} href={ROUTES.meetings} /> : null}
        </div>

        <div className="mt-8 grid gap-x-10 gap-y-8 pb-6 @4xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-w-0 flex-col gap-8">
            {team ? (
              <Section title="Attendance" href={ROUTES.attendanceRecords}>
                {team.week.length ? <AttendanceChart days={team.week} /> : <Empty>No attendance recorded yet.</Empty>}
              </Section>
            ) : null}
            {projects ? (
              <Section title="Active projects" href={ROUTES.projects}>
                <Rows empty="No active projects.">
                  {projects.items.map((p) => (
                    <Row key={p.id} href={ROUTES.project(p.id)} title={p.name} note={`${p.manager.name} · ${tx("Due date")}: ${formatDay(p.due_date)}`}>
                      {p.is_overdue ? <OverdueBadge /> : null}
                      <ProgressBar value={p.progress} label={`${p.name}: ${tx("Progress")}`} />
                    </Row>
                  ))}
                </Rows>
              </Section>
            ) : null}
            {tasks ? (
              <Section title="Tasks due soon" href={ROUTES.tasks}>
                <Rows empty="No tasks with a due date.">
                  {tasks.due_soon.map((t) => (
                    <Row key={t.id} href={`${ROUTES.project(t.project.id)}?task=${t.id}`} title={t.title} note={`${t.project.name} · ${formatDay(t.due_date)}`}>
                      {t.is_overdue ? <OverdueBadge /> : null}
                      <Status value={t.status} />
                    </Row>
                  ))}
                </Rows>
              </Section>
            ) : null}
          </div>
          <aside className="flex min-w-0 flex-col gap-8">
            {requests ? (
              <Section title="Pending requests" href={ROUTES.requests}>
                <Rows empty="Nothing is waiting.">
                  {requests.items.map((r) => (
                    <Row key={r.id} href={`${ROUTES.requests}?request=${r.id}`} title={r.employee.name} note={`${tx(r.leave_type?.name ?? "Permission")} · ${formatDay(r.start_date)}`} />
                  ))}
                </Rows>
              </Section>
            ) : null}
            {meetings ? (
              <Section title="Upcoming meetings" href={ROUTES.meetings}>
                <Rows empty="No meetings planned.">
                  {meetings.items.map((m) => (
                    <Row key={m.id} href={ROUTES.meeting(m.id)} title={m.title} note={`${formatDateTime(m.start_at)}${m.location ? ` · ${m.location}` : ""}`} />
                  ))}
                </Rows>
              </Section>
            ) : null}
            {activity.length ? (
              <Section title="Recent activity">
                <ul className="flex flex-col gap-3 text-sm">
                  {activity.map((a) => (
                    <li key={a.id}>
                      <span className="font-medium">{a.actor}</span> <span className="text-muted-foreground">{tx(ACTIONS[a.action] ?? a.action)}</span> {a.label}
                      <span className="block text-xs text-muted-foreground">{formatRelative(a.created_at, tx)}</span>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}
          </aside>
        </div>
      </div>
    </AppPageLayout>
  );
}

function Stat({ label, value, note, href }: { label: string; value: React.ReactNode; note?: string; href: string }) {
  const tx = useText();
  return (
    <Link href={href} className="rounded-xl border p-4 outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring">
      <span className="text-sm text-muted-foreground">{tx(label)}</span>
      <span className="mt-1 block text-2xl font-medium tracking-tight">{value}</span>
      <span className="block min-h-4 text-xs text-muted-foreground">{note}</span>
    </Link>
  );
}

function Section({ title, href, children }: { title: string; href?: string; children: React.ReactNode }) {
  const tx = useText();
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-base font-medium">{tx(title)}</h2>
        {href ? (
          <Button size="sm" variant="ghost" nativeButton={false} render={<Link href={href} aria-label={`${tx("View all")}: ${tx(title)}`} />}>
            {tx("View all")}
            <ChevronRight className="size-4" />
          </Button>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function Empty({ children }: { children: string }) {
  const tx = useText();
  return <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">{tx(children)}</p>;
}

function Rows({ empty, children }: { empty: string; children: React.ReactNode[] }) {
  return children.length ? <ul className="divide-y rounded-xl border">{children}</ul> : <Empty>{empty}</Empty>;
}

function Row({ href, title, note, children }: { href: string; title: string; note: string; children?: React.ReactNode }) {
  return (
    <li>
      <Link href={href} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm outline-none hover:bg-muted/50 focus-visible:bg-muted/50">
        <span className="min-w-0 flex-1 basis-40">
          <span className="block truncate font-medium" lang="und">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">{note}</span>
        </span>
        {children}
      </Link>
    </li>
  );
}
