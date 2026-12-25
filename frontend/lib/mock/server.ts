import type { AccountSession, NotificationList, Workspace } from "@/lib/api/types";
import type { HttpRequest } from "@/lib/api/http-client";
import { formatDay } from "@/lib/formatters";
import { db, newId, saveDb, transaction } from "@/lib/mock/db";
import { audit, fail, find, invalid, makeCtx, paginate, type Args } from "@/lib/mock/core";
import { checkUpload, content, deleteFile, drive, storeUpload } from "@/lib/mock/drive";
import { toExcel, toPdf } from "@/lib/mock/export";
import { dashboard, report, reportForExport } from "@/lib/mock/insights";
import { changePassword, departments, employees, positions, roles, session, settings, updateProfile, users } from "@/lib/mock/people";
import { display, logRefusedScan, scan, stations } from "@/lib/mock/qr";
import { backups, telegram } from "@/lib/mock/system";
import { attendance, attendanceReminders, leave, requests } from "@/lib/mock/time";
import { meetingReminders, meetings, projects, tasks } from "@/lib/mock/work";
import { isEmail } from "@/lib/validation";
import { mergePreferences, normalizePreferences } from "@/lib/preferences-schema";

/**
 * The REST API of PROJECT_SPEC.md running in the browser on sample data. Each request is checked and answered like the
 * real one, and a request that fails changes nothing.
 */

type Handler = (args: Args) => unknown;

const notifications = {
  list({ ctx, query }: Args): NotificationList {
    const rows = db().notifications.filter((n) => n.user_id === ctx.user.id);
    const items = rows.filter((n) => query.unread !== true || !n.read_at).map(({ user_id: _user, key: _key, ...rest }) => rest);
    return { ...paginate(items, query, "-created_at"), unread: rows.filter((n) => !n.read_at).length };
  },
  read({ ctx, id }: Args) {
    const row = find(db().notifications.filter((n) => n.user_id === ctx.user.id), id, "Notification");
    row.read_at ??= ctx.now;
  },
  readAll({ ctx }: Args) {
    for (const row of db().notifications) if (row.user_id === ctx.user.id) row.read_at ??= ctx.now;
  },
};

const ROUTES: Record<string, Handler> = {
  "GET /auth/me": ({ ctx }) => session(ctx),
  "PATCH /auth/profile": updateProfile,
  "POST /auth/password": changePassword,
  "GET /auth/preferences": ({ ctx }) => normalizePreferences(ctx.user.preferences),
  "PATCH /auth/preferences": ({ ctx, body }) => (ctx.user.preferences = mergePreferences(normalizePreferences(ctx.user.preferences), body)),
  "GET /auth/sessions": ({ ctx }): AccountSession[] => [{ id: "current", device: "This browser", created_at: db().session_started_at ?? ctx.now, last_seen_at: ctx.now, current: true }],
  "DELETE /auth/sessions": () => undefined, // the mock only knows this browser
  "GET /workspaces": ({ ctx }): Workspace[] => [{ id: "workspace", name: db().settings.name, logo_url: db().settings.logo_url, roles: session(ctx).roles, current: true }],

  "GET /settings": settings.get, "PATCH /settings": settings.update,
  "GET /work-schedules": settings.schedules, "POST /work-schedules": settings.addSchedule,
  "GET /holidays": settings.holidays, "POST /holidays": settings.saveHoliday, "PATCH /holidays/:id": settings.saveHoliday, "DELETE /holidays/:id": settings.removeHoliday,
  "GET /audit-logs": settings.audit,

  "GET /users": users.list, "POST /users": users.create, "PATCH /users/:id": users.update, "POST /users/:id/reset-password": users.resetPassword,
  "GET /permissions": roles.permissions, "GET /roles": roles.list, "POST /roles": roles.create, "PATCH /roles/:id": roles.update, "DELETE /roles/:id": roles.remove,

  "GET /directory": employees.directory,
  "GET /employees": employees.list, "POST /employees": employees.create, "GET /employees/:id": employees.get, "PATCH /employees/:id": employees.update, "DELETE /employees/:id": employees.remove,
  "GET /departments": departments.list, "POST /departments": departments.save, "PATCH /departments/:id": departments.save, "DELETE /departments/:id": departments.remove,
  "GET /positions": positions.list, "POST /positions": positions.save, "PATCH /positions/:id": positions.save, "DELETE /positions/:id": positions.remove,

  "GET /projects": projects.list, "POST /projects": projects.create, "GET /projects/:id": projects.get, "PATCH /projects/:id": projects.update, "DELETE /projects/:id": projects.remove,
  "PUT /projects/:id/members": projects.members, "POST /projects/:id/archive": projects.archive(true), "POST /projects/:id/unarchive": projects.archive(false),
  "GET /tasks": tasks.list, "POST /tasks": tasks.create, "GET /tasks/:id": tasks.get, "PATCH /tasks/:id": tasks.update, "DELETE /tasks/:id": tasks.remove,

  "GET /attendance": attendance.list, "POST /attendance": attendance.correct, "GET /attendance/today": attendance.today, "GET /attendance/summary": attendance.summary,
  "POST /attendance/check-in": attendance.checkIn, "POST /attendance/check-out": attendance.checkOut, "POST /attendance/scan": scan,
  "GET /attendance-stations": stations.list, "POST /attendance-stations": stations.create, "PATCH /attendance-stations/:id": stations.update,
  "POST /attendance-stations/:id/revoke": stations.revoke, "POST /attendance-stations/:id/renew": stations.renew, "GET /attendance-stations/:id/display-key": stations.displayKey,
  "POST /attendance/:id/correct": attendance.correct, "GET /attendance/:id/corrections": attendance.corrections,
  "GET /leave-types": leave.types, "POST /leave-types": leave.saveType, "PATCH /leave-types/:id": leave.saveType,
  "GET /leave-balances": leave.balances, "PATCH /leave-balances/:id": leave.adjust,
  "GET /requests": requests.list, "POST /requests": requests.create, "GET /requests/days": requests.days, "GET /requests/:id": requests.get,
  "POST /requests/:id/approve": requests.decide("approved"), "POST /requests/:id/reject": requests.decide("rejected"), "POST /requests/:id/cancel": requests.cancel,

  "GET /documents": drive.browse, "GET /folders": drive.folders, "POST /folders": drive.createFolder,
  "GET /documents/:id/usage": drive.usage, "GET /document-links": drive.links, "POST /document-links": drive.link, "DELETE /document-links/:id": drive.unlink,
  ...Object.fromEntries(["documents", "folders"].flatMap((kind): [string, Handler][] => [
    [`GET /${kind}/:id`, drive.get], [`PATCH /${kind}/:id`, drive.update], [`POST /${kind}/:id/trash`, drive.trash], [`POST /${kind}/:id/restore`, drive.restore],
    [`GET /${kind}/:id/grants`, drive.grants], [`PUT /${kind}/:id/grants`, drive.share],
  ])),

  "GET /meetings": meetings.list, "POST /meetings": meetings.create, "GET /meetings/conflicts": meetings.conflicts,
  "GET /meetings/:id": meetings.get, "PATCH /meetings/:id": meetings.update, "DELETE /meetings/:id": meetings.remove, "POST /meetings/:id/action-items": meetings.addAction,
  "PATCH /action-items/:id": meetings.updateAction, "DELETE /action-items/:id": meetings.removeAction, "POST /action-items/:id/convert-to-task": meetings.convert,

  "GET /backups": backups.list, "POST /backups": backups.create, "GET /backups/overview": backups.overview, "GET /backups/schedule": backups.schedule, "PUT /backups/schedule": backups.saveSchedule,
  "GET /backups/:id": backups.get, "DELETE /backups/:id": backups.remove, "GET /backups/:id/content": backups.content, "POST /backups/:id/check": backups.check, "POST /backups/:id/restore": backups.restore,
  "GET /backup-jobs": backups.jobs, "GET /backup-jobs/:id": backups.job, "GET /backup-jobs/:id/progress": backups.progress, "POST /backup-jobs/:id/undo": backups.undo,
  "GET /telegram": telegram.get, "PATCH /telegram": telegram.update, "DELETE /telegram/token": telegram.forget, "POST /telegram/test": telegram.test,
  "GET /telegram/events": telegram.events, "GET /telegram/templates": telegram.templates, "GET /telegram/deliveries": telegram.deliveries,
  "GET /telegram/account": telegram.account, "POST /telegram/account/link": telegram.link, "DELETE /telegram/account": telegram.unlink,
  "POST /telegram/destinations": telegram.saveDestination, "PATCH /telegram/destinations/:id": telegram.saveDestination, "DELETE /telegram/destinations/:id": telegram.removeDestination,
  "POST /telegram/destinations/:id/test": telegram.sendTest, "PUT /telegram/events/:id": telegram.saveEvent,
  "PUT /telegram/templates/:id": telegram.saveTemplate, "DELETE /telegram/templates/:id": telegram.resetTemplate, "POST /telegram/templates/:id/preview": telegram.preview,
  "POST /telegram/deliveries/:id/retry": telegram.retry,

  "GET /dashboard": dashboard, "GET /reports/:id": report,
  "GET /notifications": notifications.list, "POST /notifications/read-all": notifications.readAll, "POST /notifications/:id/read": notifications.read,
};

/** Finds the handler; fixed words win over ids ("/requests/days" before "/requests/:id"). */
function route(method: string, path: string): { handler: Handler; id: string } | null {
  const exact = ROUTES[`${method} ${path}`];
  if (exact) return { handler: exact, id: "" };
  const parts = path.split("/");
  // "/projects/:id/members", or below a second word: "/telegram/events/:id".
  for (const at of [2, 3]) {
    const id = decodeURIComponent(parts[at] ?? "");
    const handler = id ? ROUTES[`${method} ${parts.with(at, ":id").join("/")}`] : undefined;
    if (handler) return { handler, id };
  }
  return null;
}

/** Copies in and out, so screens can never change the stored rows directly. */
const copy = <T,>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));

const LATENCY_MS = process.env.NODE_ENV === "test" ? 0 : 150;

export async function handle<T>(path: string, options: HttpRequest): Promise<T> {
  const method = options.method ?? "GET";
  if (LATENCY_MS) await new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
  if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const answer = await respond(method, path, options);
  return (answer instanceof Blob ? answer : copy(answer)) as T;
}

async function respond(method: string, path: string, options: HttpRequest): Promise<unknown> {
  const query = Object.fromEntries(Object.entries(options.query ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== ""));

  if (path === "/health") return { status: "ok" };
  // Opened on an office screen without signing in; its key is the permission.
  if (method === "POST" && path === "/attendance/display") return display((options.body ?? {}) as Record<string, unknown>);
  if (method === "POST" && path === "/auth/login") return transaction(() => login((options.body ?? {}) as Record<string, unknown>));
  if (method === "POST" && path === "/auth/logout") {
    db().current_user_id = null;
    return saveDb();
  }

  const ctx = makeCtx();
  // A temporary password only opens the "choose a new password" screen.
  if (ctx.user.must_change_password && !path.startsWith("/auth/")) fail(403, "password_change_required", "Choose a new password first.");

  // Files: contents are read and stored outside the database transaction.
  const file = /^\/documents\/([^/]+)\/content$/.exec(path);
  if (method === "GET" && file) return content(ctx, decodeURIComponent(file[1]));
  if (method === "POST" && path === "/documents") {
    const upload = await checkUpload(options.body);
    const id = newId();
    await storeUpload(id, upload.file);
    try {
      return transaction(() => drive.addDocument(makeCtx(), id, upload.file, upload.parent_id));
    } catch (error) {
      await deleteFile(id);
      throw error;
    }
  }
  if (method === "POST" && path.startsWith("/backups/upload?")) return transaction(() => backups.upload({ ctx: makeCtx(), id: "", query, body: {} }, options.body));
  const removed = method === "DELETE" ? /^\/(?:documents|folders)\/([^/]+)$/.exec(path) : null;
  if (removed) {
    const ids = transaction(() => drive.remove({ ctx: makeCtx(), id: decodeURIComponent(removed[1]), query, body: {} }));
    await Promise.all(ids.map(deleteFile));
    return undefined;
  }
  const exported = /^\/reports\/([^/]+)\/export$/.exec(path);
  if (method === "GET" && exported) {
    if (query.format !== "pdf" && query.format !== "xlsx") invalid("format", "Choose PDF or Excel.");
    const table = reportForExport({ ctx, id: exported[1], query, body: {} });
    const period = query.date_from || query.date_to ? `${formatDay(query.date_from as string)} – ${formatDay((query.date_to as string) ?? ctx.today)}` : formatDay(ctx.today);
    const blob = query.format === "pdf" ? await toPdf(table, `${db().settings.name}   ·   ${period}`) : toExcel(table);
    transaction(() => audit(makeCtx(), "export", "report", exported[1], `${table.title} (${query.format === "pdf" ? "PDF" : "Excel"})`));
    return blob;
  }

  const match = route(method, path);
  if (!match) return fail(404, "not_found", "Not found.");
  if (path === "/notifications") {
    transaction(() => {
      attendanceReminders(makeCtx());
      meetingReminders(makeCtx());
    });
  }
  const args = (): Args => ({ ctx: makeCtx(), id: match.id, query, body: copy((options.body ?? {}) as Record<string, unknown>) });
  if (method === "GET") return match.handler(args());
  try {
    return transaction(() => copy(match.handler(args())));
  } catch (error) {
    // Everything the request changed is undone; the attempt itself is still recorded.
    if (path === "/attendance/scan") transaction(() => logRefusedScan(args(), error));
    throw error;
  }
}

/** Sample accounts only; the mock keeps no passwords, so any with 8 or more characters works. */
function login(body: Record<string, unknown>) {
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!isEmail(email)) invalid("email", "Enter a valid email address.");
  const user = db().users.find((u) => u.email === email);
  // The same answer for every cause, so nobody can find out which accounts exist.
  if (!user || !user.is_active || String(body.password ?? "").length < 8) return fail(401, "invalid_credentials", "The email or password is not correct.");
  const now = new Date().toISOString();
  user.last_login_at = now;
  db().current_user_id = user.id;
  db().session_started_at = now;
  return session(makeCtx());
}
