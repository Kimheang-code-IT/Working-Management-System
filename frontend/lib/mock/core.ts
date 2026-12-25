import type { Id, ModuleKey, NotificationType, Page, Ref, Scope } from "@/lib/api/types";
import { ApiHttpError, type HttpRequest } from "@/lib/api/http-client";
import { todayIn } from "@/lib/formatters";
import { db, newId, type EmployeeRow, type UserRow } from "@/lib/mock/db";
import { CATALOGUE, MODULE_OF, RANK } from "@/lib/mock/permissions";

/** What every mock endpoint needs: who is asking, what they may do, paging, audit and notifications. */

export type Ctx = { user: UserRow; employee: EmployeeRow | null; permissions: Record<string, Scope>; now: string; today: string };
export type Args = { ctx: Ctx; id: string; query: NonNullable<HttpRequest["query"]>; body: Record<string, unknown> };

export function fail(status: number, code: string, message: string, fields?: Record<string, string[]>): never {
  throw new ApiHttpError(status, code, message, null, fields);
}
export const invalid = (field: string, message: string): never => fail(422, "validation_error", message, { [field]: [message] });
export const forbidden = (message = "You don't have permission to do that."): never => fail(403, "forbidden", message);
export const conflict = (message: string): never => fail(409, "conflict", message);

export function find<T extends { id: Id }>(rows: T[], id: unknown, what: string): T {
  return rows.find((row) => row.id === id) ?? fail(404, "not_found", `${what} was not found.`);
}

// ── Access ─────────────────────────────────────────────────────────────────

export function permissionsOf(user: UserRow): Record<string, Scope> {
  const result: Record<string, Scope> = {};
  for (const role of db().roles.filter((r) => user.role_ids.includes(r.id))) {
    for (const [code, scope] of Object.entries(role.permissions)) {
      // Backups hold everything on the server, so a role alone is never enough.
      if (!CATALOGUE[code] || (code.startsWith("backups.") && !user.is_system_admin)) continue;
      if (!result[code] || RANK[scope] > RANK[result[code]]) result[code] = scope;
    }
  }
  return result;
}

export function makeCtx(): Ctx {
  const user = db().users.find((u) => u.id === db().current_user_id && u.is_active);
  if (!user) return fail(401, "unauthenticated", "Your session has ended. Sign in again.");
  return {
    user, employee: db().employees.find((e) => e.user_id === user.id) ?? null, permissions: permissionsOf(user),
    now: new Date().toISOString(), today: todayIn(db().settings.timezone),
  };
}

export function requireModule(module: ModuleKey): void {
  if (!db().settings.modules[module]) fail(403, "module_disabled", "This module is turned off for the workspace.");
}

/** The scope of a permission, or an error. Also blocks modules that are turned off. */
export function need(ctx: Ctx, code: string): Scope {
  const area = MODULE_OF[code.split(".")[0]];
  if (area) requireModule(area);
  return ctx.permissions[code] ?? forbidden();
}
export const can = (ctx: Ctx, code: string): boolean => {
  const area = MODULE_OF[code.split(".")[0]];
  return !!ctx.permissions[code] && (!area || db().settings.modules[area]);
};

/** The person, everyone below them, and everyone in departments they head. */
export function teamOf(ctx: Ctx): Set<Id> {
  const team = new Set<Id>();
  if (!ctx.employee) return team;
  team.add(ctx.employee.id);
  const headed = new Set(db().departments.filter((d) => d.head_id === ctx.employee!.id).map((d) => d.id));
  for (let size = 0; size !== team.size; ) {
    size = team.size;
    for (const e of db().employees) if ((e.manager_id && team.has(e.manager_id)) || (e.department_id && headed.has(e.department_id))) team.add(e.id);
  }
  return team;
}

/** Whether a scope covers a record of one of these employees. */
export function covers(ctx: Ctx, scope: Scope | undefined, employeeIds: (Id | null | undefined)[]): boolean {
  if (!scope) return false;
  if (scope === "all") return true;
  if (!ctx.employee) return false;
  if (scope === "own") return employeeIds.includes(ctx.employee.id);
  const team = teamOf(ctx);
  return employeeIds.some((id) => !!id && team.has(id));
}

// ── Input ──────────────────────────────────────────────────────────────────

export function text(body: Record<string, unknown>, field: string, label: string, max = 200): string {
  const value = typeof body[field] === "string" ? body[field].trim() : "";
  if (!value) invalid(field, `${label} is required.`);
  if (value.length > max) invalid(field, `${label} must be ${max} characters or fewer.`);
  return value;
}
export function optional(value: unknown, field: string, max = 5000): string | null {
  const result = typeof value === "string" ? value.trim() : "";
  if (result.length > max) invalid(field, `Use ${max} characters or fewer.`);
  return result || null;
}
export function isoDate(value: unknown, field: string, label: string): string {
  const real = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
  return real ? (value as string) : invalid(field, `${label} is not a valid date.`);
}
export const optionalDate = (value: unknown, field: string, label: string) => (value ? isoDate(value, field, label) : null);
export function oneOf<T extends string>(allowed: readonly T[], value: unknown, field: string): T {
  return allowed.includes(value as T) ? (value as T) : invalid(field, "Choose one of the options.");
}
export function timeOf(value: unknown, field: string): string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : invalid(field, "Enter a time such as 08:00.");
}
export function instant(value: unknown, field: string, label: string): string {
  const ms = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isNaN(ms) ? invalid(field, `${label} is not a valid time.`) : new Date(ms).toISOString();
}
export function unique<T extends { id: Id }>(rows: T[], id: Id | null, value: string, pick: (row: T) => string | null, field: string, message: string): void {
  if (rows.some((row) => row.id !== id && pick(row)?.toLowerCase() === value.toLowerCase())) fail(409, "duplicate", message, { [field]: [message] });
}

// ── Lists ──────────────────────────────────────────────────────────────────

export const matches = (q: unknown, ...values: (string | null | undefined)[]): boolean =>
  !q || values.some((value) => value?.toLowerCase().includes(String(q).trim().toLowerCase()));

/** Statuses and priorities sort by meaning instead of by letter. */
const ORDER = ["low", "medium", "high", "urgent", "todo", "in_progress", "in_review", "done", "planning", "active", "on_hold", "completed", "cancelled"];
function sortValue(value: unknown): string | number {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return value;
  if (typeof value === "object") return String((value as { name?: string }).name ?? "").toLowerCase();
  const order = ORDER.indexOf(String(value));
  return order >= 0 ? order : String(value).toLowerCase();
}

export function sorted<T extends object>(items: T[], query: Args["query"], defaultSort?: string): T[] {
  const sort = String(query.sort || defaultSort || "");
  const key = sort.replace(/^-/, "") as keyof T;
  const rows = [...items];
  if (sort) {
    if (items.length && !(key in items[0])) invalid("sort", "This list can't be sorted that way.");
    rows.sort((a, b) => {
      const [x, y] = [sortValue(a[key]), sortValue(b[key])];
      const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
      return sort.startsWith("-") ? -order : order;
    });
  }
  return rows;
}

export function paginate<T extends object>(items: T[], query: Args["query"], defaultSort?: string): Page<T> {
  const rows = sorted(items, query, defaultSort);
  const page = Math.max(1, Math.trunc(Number(query.page ?? 1)) || 1);
  const size = Math.min(200, Math.max(1, Math.trunc(Number(query.page_size ?? 50)) || 50));
  return { items: rows.slice((page - 1) * size, page * size), total: items.length, page, page_size: size };
}

// ── References ─────────────────────────────────────────────────────────────

export const employeeRef = (id: Id | null): Ref | null => {
  const row = id ? db().employees.find((e) => e.id === id) : undefined;
  return row ? { id: row.id, name: row.name } : null;
};
export const userRef = (id: Id): Ref => ({ id, name: db().users.find((u) => u.id === id)?.name ?? "Former user" });
export const nameRef = (rows: { id: Id; name: string }[], id: Id | null): Ref | null => {
  const row = id ? rows.find((r) => r.id === id) : undefined;
  return row ? { id: row.id, name: row.name } : null;
};
/** An employee who can be given new work. */
export function activeEmployee(id: unknown, field: string): EmployeeRow {
  const row = db().employees.find((e) => e.id === id);
  if (!row) return invalid(field, "Choose an employee.");
  if (row.status !== "active") return invalid(field, `${row.name} is not an active employee.`);
  return row;
}

// ── Side effects ───────────────────────────────────────────────────────────

type Changes = Record<string, [string | null, string | null]>;

/** Which of `fields` differ, as readable before/after values. */
export function diff<T extends object>(before: T, after: T, fields: (keyof T)[]): Changes | null {
  const show = (value: unknown) => (value === null || value === undefined ? null : typeof value === "object" ? JSON.stringify(value) : String(value));
  const entries = fields.filter((f) => show(before[f]) !== show(after[f])).map((f) => [f, [show(before[f]), show(after[f])]]);
  return entries.length ? (Object.fromEntries(entries) as Changes) : null;
}

export function audit(ctx: Ctx, action: string, entity_type: string, entity_id: Id, entity_label: string, extra: { changes?: Changes | null; reason?: string | null } = {}): void {
  db().audit.unshift({
    id: newId(), actor: ctx.user.name, action, entity_type, entity_id, entity_label, changes: extra.changes ?? null, reason: extra.reason ?? null, created_at: ctx.now,
  });
}

/** One event reaches a person once (`key`), and only if the workspace and the person want this type. */
export function notify(user_id: Id | null | undefined, type: NotificationType, key: string, title: string, message: string, link: string | null): void {
  const user = db().users.find((u) => u.id === user_id && u.is_active);
  if (!user || !db().settings.notifications[type]) return;
  const personal = (user.preferences as { notifications?: Record<string, boolean> } | null)?.notifications;
  if (personal?.[type] === false) return;
  if (db().notifications.some((n) => n.user_id === user.id && n.key === key)) return;
  db().notifications.unshift({ id: newId(), user_id: user.id, type, title, message, link, read_at: null, created_at: new Date().toISOString(), key });
}
export const notifyEmployee = (employee_id: Id | null, ...rest: Parameters<typeof notify> extends [unknown, ...infer R] ? R : never) =>
  notify(db().employees.find((e) => e.id === employee_id)?.user_id, ...rest);
