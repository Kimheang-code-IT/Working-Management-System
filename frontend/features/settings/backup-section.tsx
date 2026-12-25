"use client";

import * as React from "react";
import { DatabaseBackup, Upload } from "lucide-react";

import { SectionError, SectionSkeleton, SettingGroup, SettingRow, UnsupportedNote } from "@/components/settings/shared";
import { ConfirmDialog, Details, FilterSelect, FormDialog, ListToolbar, ProgressBar, RowMenu, Status, useList } from "@/components/shared/kit";
import { ListTable, StackedCell, type ListColumn } from "@/components/shared/list-table";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, downloadFile, errorMessageOf, refreshQueries, useAction, useQuery } from "@/lib/api/api-client";
import { ApiHttpError } from "@/lib/api/http-client";
import type { Backup, BackupJob, BackupOverview, BackupSchedule, JobProgress, TelegramEvents } from "@/lib/api/types";
import { RUNTIME } from "@/lib/config/runtime";
import { formatBytes, formatCount, formatDateTime } from "@/lib/formatters";
import { BACKUP_KIND, BACKUP_TYPE, JOB_PHASE, WEEKDAYS, optionsOf } from "@/lib/labels";
import { useText } from "@/lib/preferences";
import { TIME_ZONES } from "@/lib/preferences-schema";
import { useAccess, useSession } from "@/lib/session";

/** Settings > Backup & Restore. Only for system administrators: a backup holds the data of the whole server. */
export function BackupSection() {
  const tx = useText();
  // Stays open whatever happens to the lists behind it: a restore ends the session they need.
  const [restoring, setRestoring] = React.useState<string | null>(null);
  return (
    <>
      {RUNTIME.mode === "mock" ? <UnsupportedNote>{tx("Sample data: nothing is really backed up or restored.")}</UnsupportedNote> : null}
      <Tabs defaultValue="backups" className="min-h-0 flex-1 gap-4">
        <TabsList>
          <TabsTrigger value="backups">{tx("Backups")}</TabsTrigger>
          <TabsTrigger value="schedule">{tx("Automatic")}</TabsTrigger>
          <TabsTrigger value="restores">{tx("Restore history")}</TabsTrigger>
        </TabsList>
        <TabsContent value="backups" className="flex min-h-0 flex-col"><Backups onRestore={setRestoring} /></TabsContent>
        <TabsContent value="schedule" className="min-h-0 overflow-y-auto"><Schedule /></TabsContent>
        <TabsContent value="restores" className="flex min-h-0 flex-col"><Restores onRestore={setRestoring} /></TabsContent>
      </Tabs>
      {restoring ? <RestoreProgress id={restoring} onClose={() => setRestoring(null)} /> : null}
    </>
  );
}

// ── Following a job ─────────────────────────────────────────────────────────

/** Asks how a job is doing until it ends. Works without a session and while the rest of the system is closed. */
function useJob(id: string | undefined, onEnd?: (job: JobProgress) => void): JobProgress | null {
  const [job, setJob] = React.useState<JobProgress | null>(null);
  const ended = React.useRef(onEnd);
  React.useEffect(() => {
    ended.current = onEnd;
  });
  React.useEffect(() => {
    if (!id) return;
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    const ask = async () => {
      // Unreachable for a moment: ask again.
      const next = await api.get<JobProgress>(`/backup-jobs/${id}/progress`).catch(() => null);
      if (!alive) return;
      if (next) setJob(next);
      if (next?.status === "succeeded" || next?.status === "failed") ended.current?.(next);
      else timer = setTimeout(() => void ask(), 1000);
    };
    void ask();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [id]);
  return job?.id === id ? job : null;
}

function JobLine({ job }: { job: JobProgress | null }) {
  const tx = useText();
  const phase = tx(JOB_PHASE[job?.phase ?? ""] ?? "Waiting to start");
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <Spinner aria-hidden className="size-4" />
      <span className="flex-1">{phase}</span>
      <ProgressBar value={job?.progress ?? 0} label={phase} />
    </div>
  );
}

function RestoreProgress({ id, onClose }: { id: string; onClose: () => void }) {
  const tx = useText();
  const { logout } = useSession();
  const job = useJob(id);
  const [done, failed] = [job?.status === "succeeded", job?.status === "failed"];
  const close = () => {
    refreshQueries();
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && failed && close()}>
      <DialogContent showCloseButton={false} className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{tx(done ? "The system was restored" : failed ? "Restoring failed" : "Restoring the system")}</DialogTitle>
          <DialogDescription>
            {tx(done ? "Everyone has to sign in again." : failed ? "Nothing was changed. You can go on working." : "Nobody can use the system during the last steps. You can leave this page; the server finishes on its own.")}
          </DialogDescription>
        </DialogHeader>
        {failed ? <p role="alert" className="text-sm text-destructive">{tx(job!.error ?? "")}</p> : done ? null : <JobLine job={job} />}
        <DialogFooter>
          {done ? <Button onClick={() => void logout()}>{tx("Sign in again")}</Button> : failed ? <Button variant="outline" onClick={close}>{tx("Close")}</Button> : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Backups ─────────────────────────────────────────────────────────────────

const READY = ["completed", "incomplete"];

function Backups({ onRestore }: { onRestore: (job: string) => void }) {
  const tx = useText();
  const { can } = useAccess();
  const { run, pending } = useAction();
  const overview = useQuery<BackupOverview>("/backups/overview").data;
  const list = useList<Backup>("/backups", { sort: "-created_at" });
  const file = React.useRef<HTMLInputElement>(null);
  const [creating, setCreating] = React.useState(false);
  const [details, setDetails] = React.useState<Backup | null>(null);
  const [removing, setRemoving] = React.useState<Backup | null>(null);
  const [checking, setChecking] = React.useState<Backup | null>(null);
  const active = overview?.active_job;
  const job = useJob(active?.id, refreshQueries);
  const busy = !!active || pending || !overview?.available;

  const columns: ListColumn<Backup>[] = [
    { id: "name", header: "Name", sortable: true, className: "max-w-64", cell: (b) => <StackedCell primary={b.name} secondary={`${tx(BACKUP_KIND[b.kind])}${b.offsite === "copied" ? ` · ${tx("Off-server copy")}` : ""}`} /> },
    { id: "created_at", header: "Created", sortable: true, cell: (b) => <span className="whitespace-nowrap">{formatDateTime(b.created_at)}</span> },
    { id: "type", header: "Type", sortable: true, className: "hidden sm:table-cell", cell: (b) => tx(BACKUP_TYPE[b.type]) },
    { id: "size_bytes", header: "Size", sortable: true, className: "hidden sm:table-cell", cell: (b) => <span className="whitespace-nowrap">{b.size_bytes ? formatBytes(b.size_bytes) : "—"}</span> },
    { id: "created_by", header: "Created by", sortable: true, className: "hidden lg:table-cell", cell: (b) => tx(b.created_by) },
    { id: "status", header: "Status", sortable: true, cell: (b) => <Status value={b.status} /> },
  ];
  const upload = (chosen: File | undefined) => {
    if (chosen)
      void run(async () => {
        // The API checks this too, but it hangs up on a large wrong file and the browser then can't read its answer.
        if ((await chosen.slice(0, 10).text()) !== "WMSBACKUP1") throw new Error(tx("This isn't a backup of the Work Management System."));
        await api.post(`/backups/upload?name=${encodeURIComponent(chosen.name)}`, chosen);
      });
    if (file.current) file.current.value = "";
  };

  return (
    <>
      <div className="flex flex-col gap-4 pb-4">
        {overview ? (
          <Details items={[
            ["Last successful backup", overview.last_success_at ? formatDateTime(overview.last_success_at) : tx("Never")],
            ["Last result", overview.last_status ? <Status key="status" value={overview.last_status} /> : null],
            ["Next automatic backup", overview.next_run_at ? formatDateTime(overview.next_run_at) : tx("Off")],
            ["Backups", `${formatCount(overview.total)} · ${formatBytes(overview.size_bytes)} (${formatBytes(overview.free_bytes)} ${tx("free")})`],
          ]} />
        ) : null}
        {overview && !overview.available ? <Problem>The server has no encryption key yet (WMS_ENCRYPTION_KEY), so backups are not possible.</Problem> : null}
        {overview && !overview.worker_online ? <Problem>The background worker isn&apos;t running. Backups wait until it starts.</Problem> : null}
        {active ? <JobLine job={job} /> : null}
      </div>
      <ListToolbar list={list} placeholder="Search backups">
        <FilterSelect label="Type" value={list.filters.type} options={Object.entries(BACKUP_TYPE).map(([value, label]) => ({ value, label }))} onChange={(v) => list.setFilter("type", v)} />
        <FilterSelect label="Status" value={list.filters.status} options={optionsOf(["completed", "incomplete", "failed", "damaged"])} onChange={(v) => list.setFilter("status", v)} />
        <div className="ml-auto flex flex-wrap gap-2">
          {can("backups.restore") ? (
            <>
              <input ref={file} type="file" accept=".wmsbackup" className="hidden" aria-label={tx("Backup file")} onChange={(event) => upload(event.currentTarget.files?.[0])} />
              <Button variant="outline" disabled={busy} onClick={() => file.current?.click()}><Upload className="size-4" />{tx(pending ? "Uploading…" : "Upload")}</Button>
            </>
          ) : null}
          {can("backups.create") ? <Button disabled={busy} onClick={() => setCreating(true)}><DatabaseBackup className="size-4" />{tx("Back up now")}</Button> : null}
        </div>
      </ListToolbar>
      {/* On a phone the page scrolls, so the table keeps a useful height. */}
      <div className="flex min-h-72 flex-1 flex-col">
        <ListTable
          {...list.table}
          columns={columns}
          rowKey={(b) => b.id}
          rowLabel={(b) => b.name}
          onRowClick={setDetails}
          rowActions={(b) => (
            <RowMenu label={b.name} items={[
              { label: "Details", onSelect: () => setDetails(b) },
              { label: "Download", hidden: !can("backups.download") || !READY.includes(b.status), onSelect: () => void run(() => downloadFile(`/backups/${b.id}/content`, `${b.name}.wmsbackup`)) },
              { label: "Restore…", hidden: !can("backups.restore") || !READY.includes(b.status), disabled: busy, onSelect: () => setChecking(b) },
              { label: "Delete", hidden: !can("backups.delete"), disabled: active?.backup_id === b.id, destructive: true, onSelect: () => setRemoving(b) },
            ]} />
          )}
          emptyTitle="No backups"
          emptyDescription="Make one now, or turn on automatic backups."
        />
      </div>
      {creating ? (
        <FormDialog
          title="Back up now"
          description="Everyone can go on working while the backup is made."
          fields={[
            { name: "kind", label: "What to save", type: "select", required: true, options: Object.entries(BACKUP_KIND).map(([value, label]) => ({ value, label })), hint: "Database only leaves out the document files." },
            ...(overview?.offsite_available ? [{ name: "offsite", label: "Also copy it to the off-server folder", type: "switch" as const }] : []),
          ]}
          initial={{ kind: "full", offsite: false }}
          submitLabel="Start backup"
          onSubmit={(values) => api.post("/backups", { kind: values.kind, offsite: !!values.offsite })}
          onClose={() => setCreating(false)}
        />
      ) : null}
      {details ? <BackupDetails backup={details} onClose={() => setDetails(null)} /> : null}
      {removing ? <ConfirmDialog title="Delete this backup?" description="The file and its off-server copy are removed. This can't be undone." confirmLabel="Delete" onConfirm={() => api.delete(`/backups/${removing.id}`)} onClose={() => setRemoving(null)} /> : null}
      {checking ? <RestoreDialog backup={checking} onStarted={onRestore} onClose={() => setChecking(null)} /> : null}
    </>
  );
}

const Problem = ({ children }: { children: string }) => <p role="alert" className="text-sm text-destructive">{useText()(children)}</p>;

function Contents({ backup: b }: { backup: Backup }) {
  const tx = useText();
  const { info } = b;
  return (
    <>
      <Details items={[
        ["Created", formatDateTime(b.created_at)], ["Created by", tx(b.created_by)],
        ["Contents", tx(BACKUP_KIND[b.kind])], ["Size", b.size_bytes ? formatBytes(b.size_bytes) : null],
        ["Records", info.records === undefined ? null : formatCount(info.records)],
        ["Document files", info.files === undefined ? null : `${formatCount(info.files)} (${formatBytes(info.files_bytes ?? 0)})`],
        ["Database version", info.postgres ? `PostgreSQL ${info.postgres} · ${info.revision}` : null],
        ["Last checked", b.checked_at ? formatDateTime(b.checked_at) : null],
      ]} />
      {info.problem_count ? (
        <div className="text-sm">
          <p className="font-medium">{tx("Not everything could be saved")} ({info.problem_count})</p>
          <ul className="mt-1 max-h-32 overflow-y-auto text-muted-foreground">{info.problems?.map((p) => <li key={p} className="break-all">{p}</li>)}</ul>
        </div>
      ) : null}
    </>
  );
}

function BackupDetails({ backup, onClose }: { backup: Backup; onClose: () => void }) {
  const tx = useText();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="break-all">{backup.name}</DialogTitle>
          <DialogDescription>{tx(BACKUP_TYPE[backup.type])}</DialogDescription>
        </DialogHeader>
        <Status value={backup.status} />
        <Contents backup={backup} />
        {backup.error ? <p className="text-sm text-destructive">{tx(backup.error)}</p> : null}
      </DialogContent>
    </Dialog>
  );
}

// ── Restoring ───────────────────────────────────────────────────────────────

/** First reads and checks the whole archive, then asks for the password and a typed word. */
function RestoreDialog({ backup, onStarted, onClose }: { backup: Backup; onStarted: (job: string) => void; onClose: () => void }) {
  const tx = useText();
  const [check, setCheck] = React.useState<string>();
  const [result, setResult] = React.useState<{ backup?: Backup; error?: string }>();
  const started = React.useRef(false);
  React.useEffect(() => {
    if (started.current) return;
    started.current = true;
    api.post<BackupJob>(`/backups/${backup.id}/check`).then((job) => setCheck(job.id), (error) => setResult({ error: errorMessageOf(error) }));
  }, [backup.id]);
  const job = useJob(check, async (end) => {
    refreshQueries();
    if (end.status === "failed") return setResult({ error: end.error ?? "" });
    const fresh = await api.get<Backup>(`/backups/${backup.id}`).catch((error) => ({ error: errorMessageOf(error) }));
    setResult("error" in fresh && !("id" in fresh) ? { error: fresh.error } : { backup: fresh as Backup });
  });
  const problem = result?.error ?? result?.backup?.info.incompatible;

  if (!result?.backup || problem) {
    return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{tx(problem ? "This backup can't be restored" : "Checking the backup")}</DialogTitle>
            <DialogDescription className="break-all">{backup.name}</DialogDescription>
          </DialogHeader>
          {problem ? <p role="alert" className="text-sm text-destructive">{tx(problem)}</p> : <JobLine job={job} />}
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <ConfirmRestore
      title="Restore this backup?"
      description="It is complete, unchanged and fits this server. All data of every workspace is replaced by the backup. What was changed since then is no longer visible."
      onSubmit={async (body) => onStarted((await api.post<BackupJob>(`/backups/${backup.id}/restore`, body)).id)}
      onClose={onClose}
    >
      <Contents backup={result.backup} />
    </ConfirmRestore>
  );
}

function ConfirmRestore({ title, description, onSubmit, onClose, children }: {
  title: string; description: string; onSubmit: (body: { password: unknown; confirm: string }) => Promise<unknown>; onClose: () => void; children?: React.ReactNode;
}) {
  const tx = useText();
  return (
    <FormDialog
      title={title}
      description={description}
      fields={[
        { name: "password", label: "Your password", type: "password", required: true },
        { name: "confirm", label: "Type RESTORE to confirm", required: true },
      ]}
      submitLabel="Restore"
      onSubmit={(values) => {
        const confirm = String(values.confirm).trim();
        if (confirm !== "RESTORE") throw new ApiHttpError(422, "validation_error", "", null, { confirm: ["Type RESTORE to confirm"] });
        return onSubmit({ password: values.password, confirm });
      }}
      onClose={onClose}
    >
      {() => (
        <>
          {children}
          <p className="text-sm text-muted-foreground">{tx("A safety backup is made first. The current database is kept for some days, so the restore can be undone.")}</p>
        </>
      )}
    </FormDialog>
  );
}

function Restores({ onRestore }: { onRestore: (job: string) => void }) {
  const tx = useText();
  const { can } = useAccess();
  const list = useList<BackupJob>("/backup-jobs");
  const [open, setOpen] = React.useState<BackupJob | null>(null);
  const [undoing, setUndoing] = React.useState<BackupJob | null>(null);
  const details = useQuery<BackupJob>(open && `/backup-jobs/${open.id}`).data;
  const columns: ListColumn<BackupJob>[] = [
    { id: "created_at", header: "Started", cell: (j) => <span className="whitespace-nowrap">{formatDateTime(j.created_at)}</span> },
    { id: "backup", header: "Backup", className: "max-w-64", cell: (j) => <StackedCell primary={j.backup_name ?? "—"} secondary={tx(j.kind === "undo" ? "Restore undone" : "Restore")} /> },
    { id: "created_by", header: "Person", className: "hidden sm:table-cell", cell: (j) => j.created_by },
    { id: "status", header: "Status", cell: (j) => <Status value={j.status} /> },
  ];
  return (
    <>
      <ListTable
        {...list.table}
        columns={columns}
        rowKey={(j) => j.id}
        rowLabel={(j) => j.backup_name ?? j.id}
        onRowClick={setOpen}
        rowActions={(j) => (
          <RowMenu label={j.backup_name ?? j.id} items={[
            { label: "Details", onSelect: () => setOpen(j) },
            { label: "Undo restore…", hidden: !j.can_undo || !can("backups.restore"), destructive: true, onSelect: () => setUndoing(j) },
          ]} />
        )}
        emptyTitle="Nothing was restored yet"
        emptyDescription="Restores and their results are listed here."
      />
      {open ? (
        <Dialog open onOpenChange={(next) => !next && setOpen(null)}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle className="break-all">{open.backup_name ?? "—"}</DialogTitle>
              <DialogDescription>{open.created_by} · {formatDateTime(open.created_at)}</DialogDescription>
            </DialogHeader>
            <Status value={open.status} />
            {details?.safety_backup ? <Details items={[["Safety backup", details.safety_backup]]} /> : null}
            <ol className="flex max-h-72 flex-col gap-1 overflow-y-auto text-sm">
              {details?.log?.map((line, i) => <li key={i} className="break-words"><span className="text-muted-foreground tabular-nums">{formatDateTime(line.at)}</span> {line.message}</li>)}
            </ol>
          </DialogContent>
        </Dialog>
      ) : null}
      {undoing ? (
        <ConfirmRestore
          title="Undo this restore?"
          description="The database from before the restore comes back. What was changed since the restore is no longer visible."
          onSubmit={async (body) => onRestore((await api.post<BackupJob>(`/backup-jobs/${undoing.id}/undo`, body)).id)}
          onClose={() => setUndoing(null)}
        />
      ) : null}
    </>
  );
}

// ── Schedule ────────────────────────────────────────────────────────────────

const FREQUENCIES = [{ value: "daily", label: "Every day" }, { value: "weekly", label: "Every week" }, { value: "monthly", label: "Every month" }];
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(i >> 1).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
const KEEP = [7, 14, 30, 60, 90, 180, 365];
const same = (values: (string | number)[], current: string | number) => [...new Set([current, ...values])].map((v) => ({ value: String(v), label: String(v) }));

function Schedule() {
  const tx = useText();
  const { can } = useAccess();
  const { run, pending } = useAction();
  const { data, error } = useQuery<BackupSchedule>("/backups/schedule");
  const overview = useQuery<BackupOverview>("/backups/overview").data;
  const telegram = useQuery<TelegramEvents>(can("telegram.events") ? "/telegram/events" : null).data;
  if (error) return <SectionError message={error} onRetry={refreshQueries} />;
  if (!data) return <SectionSkeleton />;
  const locked = pending || !can("backups.manage");
  const { next_run_at, ...plan } = data;
  const change = (patch: Partial<BackupSchedule>) => void run(() => api.put("/backups/schedule", { ...plan, ...patch }));
  const pick = (label: string, value: string | number, options: { value: string; label: string }[], save: (value: string) => void) =>
    locked ? <span className="text-sm">{tx(options.find((o) => o.value === String(value))?.label ?? String(value))}</span> : <FilterSelect label={label} allLabel={null} value={value} options={options} onChange={(v) => v && save(v)} />;
  return (
    <div className="flex flex-col gap-6">
      <SettingGroup title={tx("Schedule")}>
        <SettingRow label={tx("Automatic backups")} htmlFor="backup-enabled" description={next_run_at ? `${tx("Next automatic backup")}: ${formatDateTime(next_run_at)}` : tx("Off")}>
          <Switch id="backup-enabled" checked={plan.enabled} disabled={locked || !overview?.available} onCheckedChange={(enabled) => change({ enabled })} />
        </SettingRow>
        <SettingRow label={tx("How often")}>
          {pick("Repeat", plan.frequency, FREQUENCIES, (v) => change({ frequency: v as BackupSchedule["frequency"] }))}
          {plan.frequency === "weekly" ? pick("Day", plan.weekday, WEEKDAYS.map((label, i) => ({ value: String(i + 1), label })), (v) => change({ weekday: Number(v) })) : null}
          {plan.frequency === "monthly" ? pick("Day", plan.day, Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })), (v) => change({ day: Number(v) })) : null}
        </SettingRow>
        <SettingRow label={tx("Time")} description={tx("A time that passes while the server is off is caught up once.")}>
          {pick("Time", plan.time, same(TIMES, plan.time), (time) => change({ time }))}
          {pick("Time zone", plan.timezone, same([...TIME_ZONES], plan.timezone), (timezone) => change({ timezone }))}
        </SettingRow>
      </SettingGroup>
      <SettingGroup title={tx("Contents and storage")}>
        <SettingRow label={tx("Include documents")} htmlFor="backup-documents" description={tx("Without them only the database is saved.")}>
          <Switch id="backup-documents" checked={plan.include_documents} disabled={locked} onCheckedChange={(include_documents) => change({ include_documents })} />
        </SettingRow>
        <SettingRow label={tx("Off-server copy")} htmlFor="backup-offsite" description={tx(overview?.offsite_available ? "Every automatic backup is also copied, encrypted, to the second folder." : "The server has no second folder yet (WMS_BACKUP_OFFSITE_DIR).")}>
          <Switch id="backup-offsite" checked={plan.offsite} disabled={locked || (!overview?.offsite_available && !plan.offsite)} onCheckedChange={(offsite) => change({ offsite })} />
        </SettingRow>
        <SettingRow label={tx("Keep for")} description={tx("Older automatic backups are deleted, but never the newest good one. Other backups stay until you delete them.")}>
          {pick("Days", plan.retention_days, same(KEEP, plan.retention_days).sort((a, b) => Number(a.value) - Number(b.value)), (v) => change({ retention_days: Number(v) }))}
        </SettingRow>
      </SettingGroup>
      {telegram ? (
        <SettingGroup title={tx("Telegram messages")}>
          {(["backup.succeeded", "backup.failed"] as const).map((event) => {
            const rule = telegram.events.find((e) => e.event === event)!;
            return (
              <SettingRow key={event} label={tx(event === "backup.failed" ? "When a backup fails" : "When a backup succeeds")} htmlFor={event}>
                <Switch id={event} checked={rule.enabled} disabled={pending} onCheckedChange={(enabled) => void run(() => api.put(`/telegram/events/${event}`, { enabled, destination_id: rule.destination_id }))} />
              </SettingRow>
            );
          })}
        </SettingGroup>
      ) : null}
    </div>
  );
}
