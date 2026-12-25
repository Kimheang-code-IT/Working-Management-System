import type { Backup, BackupJob, BackupOverview, BackupSchedule, TelegramDelivery, TelegramEvents, TelegramTemplate } from "@/lib/api/types";
import { audit, conflict, find, invalid, matches, need, oneOf, optional, paginate, text, timeOf, unique, type Args } from "@/lib/mock/core";
import { db, newId, type SystemRow } from "@/lib/mock/db";
import CATALOGUE from "@/lib/mock/telegram-events.json";

/**
 * Backups and Telegram on sample data. The screens work and the rules are those of the API, but nothing is backed up,
 * restored or sent: that needs the server.
 */

const sys = (): SystemRow => db().system;
/** How long a pretended job takes. */
const TAKES_MS = process.env.NODE_ENV === "test" ? 0 : 3000;
const PHASES: Record<string, string[]> = {
  backup: ["database", "files", "checking"], check: ["checking"],
  restore: ["checking", "restoring", "verifying", "safety", "switching"], undo: ["checking", "safety", "switching"],
};

/** Moves the running job on by the clock. */
function settle(): void {
  for (const job of sys().jobs.filter((j) => j.status === "running")) {
    const share = TAKES_MS ? (Date.now() - Date.parse(job.created_at)) / TAKES_MS : 1;
    if (share < 1) {
      job.progress = Math.round(share * 100);
      job.phase = PHASES[job.kind][Math.floor(share * PHASES[job.kind].length)];
      continue;
    }
    const now = new Date().toISOString();
    Object.assign(job, { status: "succeeded", progress: 100, finished_at: now, can_undo: job.kind !== "backup" && job.kind !== "check" });
    const backup = sys().backups.find((b) => b.id === job.backup_id);
    if (backup && (job.kind === "backup" || job.kind === "check")) {
      const files = backup.kind === "full" ? db().documents.length : 0;
      Object.assign(backup, { status: "completed", finished_at: backup.finished_at ?? now, checked_at: now, size_bytes: backup.size_bytes ?? 84_000_000 });
      backup.info = { records: db().employees.length + db().tasks.length + db().attendance.length, files, files_bytes: files * 400_000, postgres: 18, revision: "0002", problem_count: 0, problems: [], incompatible: null };
    }
    if (job.can_undo) for (const other of sys().jobs) if (other.id !== job.id) other.can_undo = false;
  }
}

function start({ ctx }: Args, kind: BackupJob["kind"], backup: Backup | null): BackupJob {
  settle();
  if (sys().jobs.some((j) => j.status === "running")) conflict("Another backup or restore is running. Try again when it has finished.");
  const job: BackupJob = {
    id: newId(), kind, backup_id: backup?.id ?? null, backup_name: backup?.name ?? "Previous database", status: "running", phase: null, progress: 0, error: null,
    created_at: ctx.now, finished_at: null, created_by: ctx.user.name, can_undo: false,
  };
  sys().jobs.unshift(job);
  return job;
}

function addBackup({ ctx }: Args, type: Backup["type"], kind: Backup["kind"], name?: string): Backup {
  const id = newId();
  const backup: Backup = {
    id, name: name ?? `wms-${kind}-${ctx.now.replace(/[-:]/g, "").replace("T", "-").slice(0, 15)}-${id.slice(0, 4)}`, type, kind, status: "running", size_bytes: null,
    created_at: ctx.now, finished_at: null, created_by: ctx.user.name, error: null, offsite: null, checked_at: null, info: {},
  };
  sys().backups.unshift(backup);
  return backup;
}

function nextRun(plan: Omit<BackupSchedule, "next_run_at">): string | null {
  if (!plan.enabled) return null;
  const next = new Date();
  const [hours, minutes] = plan.time.split(":").map(Number);
  next.setUTCHours(hours - 7, minutes, 0, 0);
  const fits = () => plan.frequency === "daily" || (plan.frequency === "weekly" ? (next.getUTCDay() || 7) === plan.weekday : next.getUTCDate() === Math.min(plan.day, 28));
  while (next.getTime() <= Date.now() || !fits()) next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString();
}

/** Any password of a sample account works, as when signing in. */
function confirmed({ body }: Args): void {
  if (String(body.password ?? "").length < 8) invalid("password", "The password is not correct.");
  if (body.confirm !== "RESTORE") invalid("confirm", "Type RESTORE to confirm");
}

export const backups = {
  overview({ ctx }: Args): BackupOverview {
    need(ctx, "backups.view");
    settle();
    const rows = sys().backups;
    return {
      available: true, worker_online: true, offsite_available: false,
      last_success_at: rows.find((b) => b.status === "completed")?.finished_at ?? null, last_status: rows.find((b) => b.status !== "running")?.status ?? null,
      total: rows.length, size_bytes: rows.reduce((sum, b) => sum + (b.size_bytes ?? 0), 0), free_bytes: 120_000_000_000,
      next_run_at: nextRun(sys().schedule), active_job: sys().jobs.find((j) => j.status === "running") ?? null,
    };
  },
  list({ ctx, query }: Args) {
    need(ctx, "backups.view");
    settle();
    return paginate(sys().backups.filter((b) => matches(query.q, b.name, b.created_by) && (!query.type || b.type === query.type) && (!query.status || b.status === query.status)), query, "-created_at");
  },
  get({ ctx, id }: Args) {
    need(ctx, "backups.view");
    settle();
    return find(sys().backups, id, "Backup");
  },
  create(args: Args) {
    need(args.ctx, "backups.create");
    const kind = oneOf(["full", "database"] as const, args.body.kind, "kind");
    settle();
    const backup = addBackup(args, "manual", kind);
    audit(args.ctx, "create", "backup", backup.id, backup.name);
    return start(args, "backup", backup);
  },
  upload(args: Args, file: unknown) {
    need(args.ctx, "backups.restore");
    if (!(file instanceof File) || !file.name.endsWith(".wmsbackup")) return invalid("file", "This isn't a backup of the Work Management System.");
    const backup = addBackup(args, "uploaded", "full", `uploaded-${file.name.replace(/\.wmsbackup$/, "").slice(0, 60)}`);
    backup.size_bytes = file.size;
    audit(args.ctx, "upload", "backup", backup.id, backup.name);
    return start(args, "check", backup);
  },
  content({ ctx, id }: Args): Blob {
    need(ctx, "backups.download");
    return new Blob([`WMSBACKUP1\nSample data: "${find(sys().backups, id, "Backup").name}" is not a real backup.\n`]);
  },
  remove({ ctx, id }: Args) {
    need(ctx, "backups.delete");
    const backup = find(sys().backups, id, "Backup");
    if (sys().jobs.some((j) => j.status === "running" && j.backup_id === id)) conflict("This backup is in use right now.");
    sys().backups = sys().backups.filter((b) => b.id !== id);
    audit(ctx, "delete", "backup", backup.id, backup.name);
  },
  check(args: Args) {
    need(args.ctx, "backups.restore");
    return start(args, "check", find(sys().backups, args.id, "Backup"));
  },
  restore(args: Args) {
    need(args.ctx, "backups.restore");
    confirmed(args);
    const backup = find(sys().backups, args.id, "Backup");
    const job = start(args, "restore", backup);
    const safety = addBackup(args, "safety", "full");
    Object.assign(safety, { status: "completed", finished_at: args.ctx.now, size_bytes: 84_000_000 });
    audit(args.ctx, "restore", "backup", backup.id, backup.name);
    return job;
  },
  undo(args: Args) {
    need(args.ctx, "backups.restore");
    confirmed(args);
    settle();
    if (!find(sys().jobs, args.id, "Job").can_undo) conflict("This restore can't be undone any more.");
    return start(args, "undo", null);
  },
  jobs({ ctx, query }: Args) {
    need(ctx, "backups.view");
    settle();
    return paginate(sys().jobs.filter((j) => j.kind === "restore" || j.kind === "undo"), query, "-created_at");
  },
  job({ ctx, id }: Args) {
    need(ctx, "backups.view");
    settle();
    const job = find(sys().jobs, id, "Job");
    return { ...job, safety_backup: null, log: PHASES[job.kind].map((phase) => ({ at: job.created_at, message: `Step: ${phase}` })) };
  },
  progress({ id }: Args) {
    settle();
    const { kind, status, phase, progress, error } = find(sys().jobs, id, "Job");
    return { id, kind, status, phase, progress, error };
  },
  schedule({ ctx }: Args): BackupSchedule {
    need(ctx, "backups.view");
    return { ...sys().schedule, next_run_at: nextRun(sys().schedule) };
  },
  saveSchedule(args: Args): BackupSchedule {
    const { ctx, body } = args;
    need(ctx, "backups.manage");
    const days = Number(body.retention_days);
    if (!Number.isInteger(days) || days < 1 || days > 3650) invalid("retention_days", "Enter 1 to 3650 days.");
    sys().schedule = {
      enabled: !!body.enabled, frequency: oneOf(["daily", "weekly", "monthly"] as const, body.frequency, "frequency"), weekday: Number(body.weekday), day: Number(body.day),
      time: timeOf(body.time, "time"), timezone: text(body, "timezone", "Time zone"), retention_days: days, include_documents: !!body.include_documents, offsite: !!body.offsite,
    };
    audit(ctx, "update", "backup", "schedule", "Backup schedule");
    return backups.schedule(args);
  },
};

// ── Telegram ────────────────────────────────────────────────────────────────

/** Written from backend/app/services/telegram_events.py, which decides. */
const EVENTS = CATALOGUE.events as Record<string, { group: string; variables: string[]; en: string; km: string; default_on: boolean }>;
const known = (event: string) => (EVENTS[event] ? event : find([], event, "Event"));

function log(event: string, destination: string, now: string): void {
  const row: TelegramDelivery = { id: newId(), event, destination, status: "sent", attempts: 1, error: null, created_at: now, sent_at: now };
  sys().deliveries.unshift(row);
}

function checkTexts(event: string, body: Args["body"]): { en: string; km: string } {
  const texts = { en: text(body, "en", "English", 1000), km: text(body, "km", "Khmer", 1000) };
  for (const field of ["en", "km"] as const) {
    const unknown = [...texts[field].matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).filter((v) => !EVENTS[event].variables.includes(v));
    if (unknown.length) invalid(field, `Unknown: ${unknown.map((v) => `{${v}}`).join(", ")}`);
  }
  return texts;
}

const templateOut = (event: string): TelegramTemplate => {
  const { group, variables, en, km } = EVENTS[event];
  const own = sys().telegram.templates[event];
  return { event, group, variables, customised: !!own, en: own?.en ?? en, km: own?.km ?? km };
};

export const telegram = {
  get({ ctx }: Args) {
    need(ctx, "telegram.manage");
    const { enabled, bot_username, language, last_test_at, destinations } = sys().telegram;
    return { available: true, enabled, has_token: !!bot_username, bot_username, language, status: bot_username ? "connected" : "not_set_up", last_test_at, last_error: null, destinations };
  },
  update(args: Args) {
    const { ctx, body } = args;
    need(ctx, "telegram.manage");
    const t = sys().telegram;
    if (body.bot_token !== undefined) {
      if (!/^\d{5,20}:[\w-]{30,100}$/.test(String(body.bot_token).trim())) invalid("bot_token", "The bot token is not valid.");
      // The token isn't kept: sample data has no use for it.
      Object.assign(t, { bot_username: "sample_wms_bot", last_test_at: ctx.now });
    }
    if (body.enabled !== undefined) {
      if (body.enabled && !t.bot_username) conflict("Enter the bot token first.");
      t.enabled = !!body.enabled;
    }
    if (body.language !== undefined) t.language = oneOf(["en", "km", "both"] as const, body.language, "language");
    audit(ctx, "update", "telegram", "telegram", "Telegram settings");
    return telegram.get(args);
  },
  forget(args: Args) {
    need(args.ctx, "telegram.manage");
    Object.assign(sys().telegram, { enabled: false, bot_username: null, last_test_at: null, linked: [] });
    audit(args.ctx, "delete", "telegram", "telegram", "Telegram bot token");
    return telegram.get(args);
  },
  test({ ctx }: Args) {
    need(ctx, "telegram.manage");
    const t = sys().telegram;
    if (!t.bot_username) return conflict("Enter the bot token first.");
    t.last_test_at = ctx.now;
    return { bot_username: t.bot_username, destinations: t.destinations.map((d) => ({ name: d.name, ok: true, message: d.name })) };
  },
  saveDestination({ ctx, id, body }: Args) {
    need(ctx, "telegram.manage");
    const t = sys().telegram;
    const name = text(body, "name", "Name", 80);
    const chat_id = text(body, "chat_id", "Chat ID", 40);
    if (!/^(-?\d{1,20}|@[A-Za-z]\w{4,31})$/.test(chat_id)) invalid("chat_id", "Enter a number such as -1001234567890, or @channelname.");
    unique(t.destinations, id || null, name, (d) => d.name, "name", "A destination with this name already exists.");
    const row = id ? find(t.destinations, id, "Destination") : { id: newId(), name, chat_id, topic_id: null, is_default: false };
    if (!id) t.destinations.push(row);
    const topic = Number(optional(String(body.topic_id ?? ""), "topic_id", 10) ?? 0);
    const is_default = !!body.is_default || row.is_default || !t.destinations.some((d) => d.is_default);
    if (is_default) for (const d of t.destinations) d.is_default = false;
    Object.assign(row, { name, chat_id, topic_id: topic || null, is_default });
    audit(ctx, id ? "update" : "create", "telegram", row.id, name);
    return row;
  },
  removeDestination({ ctx, id }: Args) {
    need(ctx, "telegram.manage");
    const t = sys().telegram;
    const row = find(t.destinations, id, "Destination");
    if (row.is_default && t.destinations.length > 1) conflict("Make another destination the default first.");
    t.destinations = t.destinations.filter((d) => d.id !== id);
    for (const rule of Object.values(t.rules)) if (rule.destination_id === id) rule.destination_id = null;
    audit(ctx, "delete", "telegram", id, row.name);
  },
  sendTest({ ctx, id }: Args) {
    need(ctx, "telegram.manage");
    if (!sys().telegram.bot_username) return conflict("Enter the bot token first.");
    log("test", find(sys().telegram.destinations, id, "Destination").name, ctx.now);
    return { sent: true };
  },
  events({ ctx }: Args): TelegramEvents {
    need(ctx, "telegram.events");
    const t = sys().telegram;
    return {
      destinations: t.destinations.map(({ id, name, is_default }) => ({ id, name, is_default })),
      events: Object.entries(EVENTS).map(([event, e]) => ({ event, group: e.group, ...(t.rules[event] ?? { enabled: e.default_on, destination_id: null }) })),
    };
  },
  saveEvent({ ctx, id, body }: Args) {
    need(ctx, "telegram.events");
    const destination_id = body.destination_id ? find(sys().telegram.destinations, body.destination_id, "Destination").id : null;
    sys().telegram.rules[known(id) as string] = { enabled: !!body.enabled, destination_id };
    audit(ctx, "update", "telegram", id, `Telegram event ${id}`);
    return { event: id, group: EVENTS[id].group, enabled: !!body.enabled, destination_id };
  },
  templates({ ctx }: Args) {
    need(ctx, "telegram.events");
    return Object.keys(EVENTS).map(templateOut);
  },
  saveTemplate({ ctx, id, body }: Args) {
    need(ctx, "telegram.events");
    known(id);
    sys().telegram.templates[id] = checkTexts(id, body);
    audit(ctx, "update", "telegram", id, `Telegram text ${id}`);
    return templateOut(id);
  },
  resetTemplate({ ctx, id }: Args) {
    need(ctx, "telegram.events");
    known(id);
    delete sys().telegram.templates[id];
    return templateOut(id);
  },
  preview({ ctx, id, body }: Args) {
    need(ctx, "telegram.events");
    known(id);
    const values: Record<string, string> = { ...CATALOGUE.sample, workspace: db().settings.name, link: `${globalThis.location?.origin ?? ""}/dashboard` };
    const { en, km } = checkTexts(id, body);
    const [first, second] = [en, km].map((t) => t.replace(/\{([a-z_]+)\}/g, (_, name: string) => values[name] ?? ""));
    const { language } = sys().telegram;
    return { text: language === "en" ? first : language === "km" ? second : `${first}\n\n${second}` };
  },
  deliveries({ ctx, query }: Args) {
    need(ctx, "telegram.logs");
    return paginate(sys().deliveries.filter((d) => matches(query.q, d.event, d.destination, d.error) && (!query.status || d.status === query.status) && (!query.group || EVENTS[d.event]?.group === query.group)), query, "-created_at");
  },
  retry({ ctx, id }: Args) {
    need(ctx, "telegram.retry");
    const row = find(sys().deliveries, id, "Message");
    if (!["failed", "cancelled"].includes(row.status)) conflict("Only messages that failed can be sent again.");
    if (!sys().telegram.enabled) conflict("Turn on Telegram first.");
    Object.assign(row, { status: "sent", error: null, attempts: 1, sent_at: ctx.now });
    audit(ctx, "retry", "telegram", id, `${row.event}, ${row.destination}`);
  },
  account({ ctx }: Args) {
    const t = sys().telegram;
    const linked = t.linked.includes(ctx.user.id);
    return { available: t.enabled, linked, blocked: false, username: linked ? "sample_user" : null, linked_at: null };
  },
  link({ ctx }: Args) {
    const t = sys().telegram;
    if (!t.enabled) conflict("Telegram isn't set up for this workspace.");
    // Nobody can press Start on sample data, so it counts as done.
    if (!t.linked.includes(ctx.user.id)) t.linked.push(ctx.user.id);
    return { url: `https://t.me/${t.bot_username}`, expires_at: new Date(Date.now() + 600_000).toISOString() };
  },
  unlink({ ctx }: Args) {
    sys().telegram.linked = sys().telegram.linked.filter((id) => id !== ctx.user.id);
  },
};
