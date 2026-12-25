import type { CreatedUser, Department, DirectoryEntry, Employee, ModuleKey, NotificationType, PermissionInfo, Position, Role, Scope, Session, UserAccount } from "@/lib/api/types";
import { db, newId, type DepartmentRow, type EmployeeRow, type PositionRow, type RoleRow, type UserRow } from "@/lib/mock/db";
import {
  activeEmployee, audit, conflict, covers, diff, employeeRef, fail, find, forbidden, invalid, isoDate, matches, nameRef, need, oneOf, optional, optionalDate, paginate,
  permissionsOf, text, timeOf, unique, type Args, type Ctx,
} from "@/lib/mock/core";
import { CATALOGUE, MODULE_OF, RANK } from "@/lib/mock/permissions";
import { attendanceSettings } from "@/lib/mock/qr";
import { isValidTimeZone } from "@/lib/preferences-schema";
import { isAvatarDataUrl, isEmail, isPhone } from "@/lib/validation";
import { EMPLOYEE_STATUSES } from "@/lib/labels";

/** Account, users, roles, employees, departments, positions and workspace settings. */

// ── Account ────────────────────────────────────────────────────────────────

export function session(ctx: Ctx): Session {
  const { settings, roles } = db();
  const { user, employee } = ctx;
  return {
    user: { id: user.id, name: user.name, email: user.email, phone: user.phone, avatar_url: user.avatar_url, must_change_password: user.must_change_password, created_at: user.created_at },
    workspace: { id: "workspace", name: settings.name, logo_url: settings.logo_url, timezone: settings.timezone, locale: settings.locale, modules: { ...settings.modules } },
    roles: roles.filter((r) => user.role_ids.includes(r.id)).map((r) => r.name),
    // Permissions of modules that are off are left out, so the screens hide them.
    permissions: Object.fromEntries(
      Object.entries(ctx.permissions).filter(([code]) => {
        const area = MODULE_OF[code.split(".")[0]];
        return !area || settings.modules[area];
      }),
    ),
    employee: employee && { id: employee.id, name: employee.name, code: employee.code },
  };
}

export function updateProfile({ ctx, body }: Args): Session {
  const { user } = ctx;
  if ("name" in body) user.name = text(body, "name", "Name", 80);
  if ("phone" in body) user.phone = phone(body.phone);
  if ("avatar_url" in body) {
    const avatar = body.avatar_url;
    if (avatar !== null && (typeof avatar !== "string" || !isAvatarDataUrl(avatar))) invalid("avatar_url", "That image can't be used.");
    user.avatar_url = avatar as string | null;
  }
  return session(ctx);
}

export function changePassword({ ctx, body }: Args): void {
  // The mock keeps no passwords, so the current one can't be checked.
  if (!body.current_password) invalid("current_password", "Enter your current password.");
  if (String(body.new_password ?? "").length < 8) invalid("new_password", "Use at least 8 characters.");
  if (body.new_password === body.current_password) invalid("new_password", "Choose a password you haven't used.");
  ctx.user.must_change_password = false;
  audit(ctx, "change_password", "user", ctx.user.id, ctx.user.name);
}

function phone(value: unknown): string | null {
  const result = optional(value, "phone", 30);
  if (result && !isPhone(result)) invalid("phone", "Enter a phone number with 7–15 digits.");
  return result;
}
function email(value: unknown): string {
  const result = String(value ?? "").trim().toLowerCase();
  return isEmail(result) ? result : invalid("email", "Enter a valid email address.");
}

// ── Users ──────────────────────────────────────────────────────────────────

const userOut = (user: UserRow): UserAccount => {
  const employee = db().employees.find((e) => e.user_id === user.id);
  return {
    id: user.id, name: user.name, email: user.email, is_active: user.is_active, must_change_password: user.must_change_password, last_login_at: user.last_login_at,
    roles: db().roles.filter((r) => user.role_ids.includes(r.id)).map(({ id, name }) => ({ id, name })), employee: employee ? { id: employee.id, name: employee.name } : null,
  };
};
const isAdmin = (user: Pick<UserRow, "role_ids">) => db().roles.some((r) => r.key === "admin" && user.role_ids.includes(r.id));

/** The workspace must always keep someone who can manage it. */
function protectLastAdmin(user: UserRow, next: Pick<UserRow, "is_active" | "role_ids">): void {
  if (!user.is_active || !isAdmin(user) || (next.is_active && isAdmin(next))) return;
  if (!db().users.some((u) => u.id !== user.id && u.is_active && isAdmin(u))) conflict("This is the last active administrator. Make someone else an administrator first.");
}

/** Nobody can hand out access they don't have. Backup permissions give nothing by themselves, so they don't count. */
function checkGrantable(ctx: Ctx, permissions: Record<string, Scope>): void {
  const over = Object.entries(permissions).some(([code, scope]) => !code.startsWith("backups.") && (!ctx.permissions[code] || RANK[scope] > RANK[ctx.permissions[code]]));
  if (over) forbidden("You can't give access you don't have yourself.");
}
function roleIds(ctx: Ctx, value: unknown): string[] {
  const ids = [...new Set(Array.isArray(value) ? value.map(String) : [])];
  if (!ids.length) invalid("role_ids", "Choose at least one role.");
  for (const id of ids) checkGrantable(ctx, find(db().roles, id, "Role").permissions);
  return ids;
}
const temporaryPassword = () => `Wms-${newId().replace(/-/g, "").slice(0, 10)}`;

export const users = {
  list({ ctx, query }: Args) {
    need(ctx, "users.view");
    const rows = db().users.map(userOut).filter((u) => matches(query.q, u.name, u.email) && (!query.role_id || u.roles.some((r) => r.id === query.role_id)) && (!query.status || u.is_active === (query.status === "active")));
    return paginate(rows, query, "name");
  },
  create({ ctx, body }: Args): CreatedUser {
    need(ctx, "users.manage");
    const address = email(body.email);
    unique(db().users, null, address, (u) => u.email, "email", "An account with this email already exists.");
    const employee = body.employee_id ? find(db().employees, body.employee_id, "Employee") : null;
    if (employee?.user_id) invalid("employee_id", `${employee.name} already has an account.`);
    if (employee && employee.status !== "active") invalid("employee_id", `${employee.name} is not an active employee.`);
    const user: UserRow = {
      id: newId(), name: text(body, "name", "Name", 80), email: address, phone: null, avatar_url: null, is_active: true, must_change_password: true,
      last_login_at: null, created_at: ctx.now, role_ids: roleIds(ctx, body.role_ids), preferences: {},
    };
    db().users.push(user);
    if (employee) employee.user_id = user.id;
    audit(ctx, "create", "user", user.id, user.name);
    return { ...userOut(user), temporary_password: temporaryPassword() };
  },
  update({ ctx, id, body }: Args): UserAccount {
    need(ctx, "users.manage");
    const user = find(db().users, id, "User");
    const before = { ...user };
    const next = { ...user };
    if ("name" in body) next.name = text(body, "name", "Name", 80);
    if ("role_ids" in body) next.role_ids = roleIds(ctx, body.role_ids);
    if ("is_active" in body) next.is_active = body.is_active === true;
    const accessChanged = next.is_active !== user.is_active || [...next.role_ids].sort().join() !== [...user.role_ids].sort().join();
    if (user.id === ctx.user.id && accessChanged) forbidden("You can't change your own access.");
    if (accessChanged) checkGrantable(ctx, permissionsOf(user));
    protectLastAdmin(user, next);
    Object.assign(user, next);
    audit(ctx, "update", "user", user.id, user.name, { changes: diff(before, user, ["name", "is_active", "role_ids"]) });
    return userOut(user);
  },
  resetPassword({ ctx, id }: Args) {
    need(ctx, "users.manage");
    const user = find(db().users, id, "User");
    if (user.id === ctx.user.id) forbidden("Change your own password in your account settings.");
    checkGrantable(ctx, permissionsOf(user));
    user.must_change_password = true;
    audit(ctx, "reset_password", "user", user.id, user.name);
    return { temporary_password: temporaryPassword() };
  },
};

// ── Roles ──────────────────────────────────────────────────────────────────

const roleOut = (role: RoleRow): Role => ({ ...role, user_count: db().users.filter((u) => u.role_ids.includes(role.id)).length });

function permissionMap(ctx: Ctx, value: unknown): Record<string, Scope> {
  const result: Record<string, Scope> = {};
  for (const [code, scope] of Object.entries((value ?? {}) as Record<string, Scope>)) {
    const info = CATALOGUE[code];
    if (!info || !(scope in RANK)) return invalid("permissions", "Unknown permission.");
    result[code] = info[1] ? scope : "all";
  }
  // Doing something with records needs seeing them.
  for (const code of Object.keys(result)) {
    const view = `${code.split(".")[0]}.view`;
    if (view in CATALOGUE && !result[view]) invalid("permissions", `"${CATALOGUE[code][0]}" also needs "${CATALOGUE[view][0]}".`);
  }
  checkGrantable(ctx, result);
  return result;
}

export const roles = {
  permissions({ ctx }: Args): PermissionInfo[] {
    need(ctx, "roles.view");
    return Object.entries(CATALOGUE).map(([code, [description, scoped]]) => ({ code, module: code.split(".")[0], description, scoped }));
  },
  list({ ctx }: Args): Role[] {
    // People who create accounts need the names to choose from.
    if (!ctx.permissions["roles.view"]) need(ctx, "users.view");
    return db().roles.map(roleOut);
  },
  create({ ctx, body }: Args): Role {
    need(ctx, "roles.manage");
    const name = text(body, "name", "Name", 60);
    unique(db().roles, null, name, (r) => r.name, "name", "A role with this name already exists.");
    const role: RoleRow = { id: newId(), key: null, name, description: optional(body.description, "description", 200), permissions: permissionMap(ctx, body.permissions) };
    db().roles.push(role);
    audit(ctx, "create", "role", role.id, role.name);
    return roleOut(role);
  },
  update({ ctx, id, body }: Args): Role {
    need(ctx, "roles.manage");
    const role = find(db().roles, id, "Role");
    if (role.key === "admin") forbidden("The Admin role always has full access.");
    checkGrantable(ctx, role.permissions);
    const before = { ...role };
    if ("name" in body) {
      role.name = text(body, "name", "Name", 60);
      unique(db().roles, role.id, role.name, (r) => r.name, "name", "A role with this name already exists.");
    }
    if ("description" in body) role.description = optional(body.description, "description", 200);
    if ("permissions" in body) role.permissions = permissionMap(ctx, body.permissions);
    audit(ctx, "update", "role", role.id, role.name, { changes: diff(before, role, ["name", "description", "permissions"]) });
    return roleOut(role);
  },
  remove({ ctx, id }: Args): void {
    need(ctx, "roles.manage");
    const role = find(db().roles, id, "Role");
    if (role.key) forbidden("Default roles can't be deleted.");
    if (roleOut(role).user_count) conflict("Give the people with this role another role first.");
    db().roles = db().roles.filter((r) => r.id !== id);
    audit(ctx, "delete", "role", role.id, role.name);
  },
};

// ── Employees ──────────────────────────────────────────────────────────────

const employeeOut = (row: EmployeeRow): Employee => {
  const user = db().users.find((u) => u.id === row.user_id);
  const { department_id, position_id, manager_id, user_id: _user, ...rest } = row;
  return {
    ...rest, department: nameRef(db().departments, department_id), position: nameRef(db().positions, position_id), manager: employeeRef(manager_id),
    user: user ? { id: user.id, email: user.email, is_active: user.is_active } : null,
  };
};

function employeeFields(body: Args["body"], row: EmployeeRow): EmployeeRow {
  const next = { ...row };
  if ("name" in body || !row.name) next.name = text(body, "name", "Name", 120);
  if ("code" in body || !row.code) {
    next.code = text(body, "code", "Employee code", 30).toUpperCase();
    unique(db().employees, row.id, next.code, (e) => e.code, "code", "Another employee has this code.");
  }
  if ("name_local" in body) next.name_local = optional(body.name_local, "name_local", 120);
  if ("email" in body) next.email = body.email ? email(body.email) : null;
  if ("phone" in body) next.phone = phone(body.phone);
  if ("notes" in body) next.notes = optional(body.notes, "notes");
  if ("department_id" in body) next.department_id = body.department_id ? find(db().departments, body.department_id, "Department").id : null;
  if ("position_id" in body) next.position_id = body.position_id ? find(db().positions, body.position_id, "Position").id : null;
  if ("manager_id" in body && body.manager_id !== row.manager_id) {
    next.manager_id = body.manager_id ? activeEmployee(body.manager_id, "manager_id").id : null;
    for (let up: string | null = next.manager_id; up; up = db().employees.find((e) => e.id === up)?.manager_id ?? null) {
      if (up === row.id) invalid("manager_id", "This person reports to the employee, directly or through others.");
    }
  }
  if ("hire_date" in body || !row.hire_date) next.hire_date = isoDate(body.hire_date, "hire_date", "Hire date");
  if ("status" in body) next.status = oneOf(EMPLOYEE_STATUSES, body.status, "status");
  if ("end_date" in body) next.end_date = optionalDate(body.end_date, "end_date", "Last day");
  if (next.status !== "resigned") next.end_date = null;
  else if (!next.end_date) invalid("end_date", "Enter the last working day.");
  if (next.end_date && next.end_date < next.hire_date) invalid("end_date", "The last day can't be before the hire date.");
  return next;
}

export const employees = {
  directory({ ctx }: Args): DirectoryEntry[] {
    void ctx;
    return db().employees.filter((e) => e.status === "active").map((e) => ({
      id: e.id, name: e.name, position: nameRef(db().positions, e.position_id)?.name ?? null, department: nameRef(db().departments, e.department_id)?.name ?? null, user_id: e.user_id,
    })).sort((a, b) => a.name.localeCompare(b.name));
  },
  visible(ctx: Ctx, query: Args["query"] = {}): Employee[] {
    const scope = need(ctx, "employees.view");
    return db().employees
      .filter((e) => covers(ctx, scope, [e.id]) && matches(query.q, e.name, e.name_local, e.code, e.email) && (!query.status || e.status === query.status)
        && (!query.department_id || e.department_id === query.department_id) && (!query.position_id || e.position_id === query.position_id))
      .map(employeeOut);
  },
  list: ({ ctx, query }: Args) => paginate(employees.visible(ctx, query), query, "code"),
  get({ ctx, id }: Args): Employee {
    const row = find(db().employees, id, "Employee");
    if (!covers(ctx, need(ctx, "employees.view"), [row.id])) fail(404, "not_found", "Employee was not found.");
    return employeeOut(row);
  },
  create({ ctx, body }: Args): Employee {
    need(ctx, "employees.create");
    const row = employeeFields(body, {
      id: newId(), code: "", name: "", name_local: null, email: null, phone: null, department_id: null, position_id: null, manager_id: null, user_id: null, hire_date: "", end_date: null, status: "active", notes: null,
    });
    db().employees.push(row);
    const year = Number(ctx.today.slice(0, 4));
    for (const type of db().leave_types.filter((t) => t.is_active && t.track_balance)) {
      db().balances.push({ id: newId(), employee_id: row.id, leave_type_id: type.id, year, entitled: type.days_per_year });
    }
    audit(ctx, "create", "employee", row.id, row.name);
    return employeeOut(row);
  },
  update({ ctx, id, body }: Args): Employee {
    const row = find(db().employees, id, "Employee");
    if (!covers(ctx, need(ctx, "employees.edit"), [row.id])) fail(404, "not_found", "Employee was not found.");
    const before = { ...row };
    const next = employeeFields(body, row);
    const user = db().users.find((u) => u.id === row.user_id);
    if (next.status !== "active" && row.status === "active") {
      if (user?.id === ctx.user.id) forbidden("You can't deactivate your own profile.");
      if (user) {
        protectLastAdmin(user, { ...user, is_active: false });
        // Leaving also ends their access; the history stays.
        user.is_active = false;
      }
    }
    Object.assign(row, next);
    audit(ctx, "update", "employee", row.id, row.name, { changes: diff(before, row, ["code", "name", "name_local", "email", "phone", "department_id", "position_id", "manager_id", "hire_date", "end_date", "status"]) });
    return employeeOut(row);
  },
  remove({ ctx, id }: Args): void {
    need(ctx, "employees.delete");
    const row = find(db().employees, id, "Employee");
    const d = db();
    const used = row.user_id || d.employees.some((e) => e.manager_id === id) || d.departments.some((x) => x.head_id === id) || d.projects.some((p) => p.manager_id === id || p.member_ids.includes(id))
      || d.tasks.some((t) => t.assignee_id === id) || d.attendance.some((a) => a.employee_id === id) || d.requests.some((r) => r.employee_id === id || r.approver_id === id)
      || d.meetings.some((m) => m.organizer_id === id || m.participant_ids.includes(id)) || d.action_items.some((a) => a.assignee_id === id);
    if (used) conflict(`${row.name} has history in the system. Mark them as resigned instead.`);
    d.employees = d.employees.filter((e) => e.id !== id);
    d.balances = d.balances.filter((b) => b.employee_id !== id);
    audit(ctx, "delete", "employee", id, row.name);
  },
};

export const departments = {
  list({ ctx }: Args): Department[] {
    void ctx;
    return db().departments.map(({ head_id, ...row }) => ({ ...row, head: employeeRef(head_id), employee_count: db().employees.filter((e) => e.department_id === row.id && e.status === "active").length }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
  save({ ctx, id, body }: Args): { id: string } {
    need(ctx, "employees.manage");
    const existing = id ? find(db().departments, id, "Department") : null;
    const name = text(body, "name", "Name", 80);
    unique(db().departments, id || null, name, (d) => d.name, "name", "A department with this name already exists.");
    const row: DepartmentRow = { id: id || newId(), name, description: optional(body.description, "description", 300), head_id: body.head_id ? (body.head_id === existing?.head_id ? existing.head_id : activeEmployee(body.head_id, "head_id").id) : null };
    if (existing) Object.assign(existing, row);
    else db().departments.push(row);
    audit(ctx, existing ? "update" : "create", "department", row.id, row.name);
    return { id: row.id };
  },
  remove({ ctx, id }: Args): void {
    need(ctx, "employees.manage");
    const row = find(db().departments, id, "Department");
    if (db().employees.some((e) => e.department_id === id)) conflict("Move its employees to another department first.");
    if (db().grants.some((g) => g.subject_type === "department" && g.subject_id === id)) conflict("Documents are shared with this department. Stop sharing them first.");
    db().departments = db().departments.filter((d) => d.id !== id);
    audit(ctx, "delete", "department", id, row.name);
  },
};

export const positions = {
  list({ ctx }: Args): Position[] {
    void ctx;
    return db().positions.map((row) => ({ ...row, employee_count: db().employees.filter((e) => e.position_id === row.id && e.status === "active").length })).sort((a, b) => a.name.localeCompare(b.name));
  },
  save({ ctx, id, body }: Args): { id: string } {
    need(ctx, "employees.manage");
    const existing = id ? find(db().positions, id, "Position") : null;
    const name = text(body, "name", "Name", 80);
    unique(db().positions, id || null, name, (p) => p.name, "name", "A position with this name already exists.");
    const row: PositionRow = { id: id || newId(), name, description: optional(body.description, "description", 300) };
    if (existing) Object.assign(existing, row);
    else db().positions.push(row);
    audit(ctx, existing ? "update" : "create", "position", row.id, row.name);
    return { id: row.id };
  },
  remove({ ctx, id }: Args): void {
    need(ctx, "employees.manage");
    const row = find(db().positions, id, "Position");
    if (db().employees.some((e) => e.position_id === id)) conflict("Give its employees another position first.");
    db().positions = db().positions.filter((p) => p.id !== id);
    audit(ctx, "delete", "position", id, row.name);
  },
};

// ── Workspace settings ─────────────────────────────────────────────────────

const flags = <K extends string>(current: Record<K, boolean>, patch: unknown, field: string): Record<K, boolean> => {
  const next = { ...current };
  for (const [key, value] of Object.entries((patch ?? {}) as Record<K, unknown>)) {
    if (!(key in current) || typeof value !== "boolean") invalid(field, "Unknown setting.");
    next[key as K] = value as boolean;
  }
  return next;
};

export const settings = {
  get({ ctx }: Args) {
    need(ctx, "settings.view");
    return db().settings;
  },
  update({ ctx, body }: Args) {
    need(ctx, "settings.manage");
    const row = db().settings;
    const before = { ...row };
    if ("name" in body) row.name = text(body, "name", "Workspace name", 80);
    if ("logo_url" in body) {
      if (body.logo_url !== null && !isAvatarDataUrl(String(body.logo_url))) invalid("logo_url", "That image can't be used.");
      row.logo_url = body.logo_url as string | null;
    }
    if ("timezone" in body) row.timezone = isValidTimeZone(body.timezone) ? body.timezone : invalid("timezone", "Choose a time zone.");
    if ("locale" in body) row.locale = oneOf(["en", "km"] as const, body.locale, "locale");
    if ("notifications" in body) row.notifications = flags<NotificationType>(row.notifications, body.notifications, "notifications");
    if ("modules" in body) {
      const modules = flags<ModuleKey>(row.modules, body.modules, "modules");
      if (modules.requests && !modules.attendance) conflict("Leave & Permission needs Attendance. Turn Leave & Permission off first.");
      row.modules = modules;
    }
    if ("attendance" in body) row.attendance = attendanceSettings(row.attendance, body.attendance);
    const changes = { ...diff(before.attendance, row.attendance, Object.keys(row.attendance) as (keyof typeof row.attendance)[]), ...diff(before, row, ["name", "timezone", "locale", "modules", "notifications"]) };
    audit(ctx, "update", "settings", "settings", "Workspace settings", { changes });
    return row;
  },
  schedules: ({ ctx }: Args) => {
    need(ctx, "settings.view");
    return [...db().schedules].sort((a, b) => b.effective_from.localeCompare(a.effective_from));
  },
  /** A new schedule applies from its date on, so earlier attendance keeps the hours of its time. */
  addSchedule({ ctx, body }: Args) {
    need(ctx, "settings.manage");
    const effective_from = isoDate(body.effective_from, "effective_from", "Start date");
    if (effective_from < ctx.today) invalid("effective_from", "A new schedule can only start today or later.");
    const [start_time, end_time] = [timeOf(body.start_time, "start_time"), timeOf(body.end_time, "end_time")];
    if (end_time <= start_time) invalid("end_time", "Work must end after it starts.");
    const break_start = body.break_start ? timeOf(body.break_start, "break_start") : null;
    const break_end = body.break_end ? timeOf(body.break_end, "break_end") : null;
    if (!break_start !== !break_end) invalid("break_end", "Enter both the start and end of the break.");
    if (break_start && break_end && !(start_time < break_start && break_start < break_end && break_end < end_time)) invalid("break_end", "The break must be inside working hours.");
    const work_days = [...new Set(Array.isArray(body.work_days) ? body.work_days.map(Number) : [])].sort();
    if (!work_days.length || work_days.some((d) => !(d >= 1 && d <= 7))) invalid("work_days", "Choose at least one working day.");
    const grace_minutes = Number(body.grace_minutes);
    if (!Number.isInteger(grace_minutes) || grace_minutes < 0 || grace_minutes > 120) invalid("grace_minutes", "Use 0 to 120 minutes.");
    const row = { id: newId(), effective_from, start_time, end_time, break_start, break_end, work_days, grace_minutes };
    db().schedules = [...db().schedules.filter((s) => s.effective_from !== effective_from), row];
    audit(ctx, "create", "schedule", row.id, `Work schedule from ${effective_from}`);
    return row;
  },
  holidays: ({ query }: Args) => db().holidays.filter((h) => !query.year || h.date.startsWith(String(query.year))).sort((a, b) => a.date.localeCompare(b.date)),
  saveHoliday({ ctx, id, body }: Args) {
    need(ctx, "settings.manage");
    const existing = id ? find(db().holidays, id, "Holiday") : null;
    const row = { id: id || newId(), date: isoDate(body.date, "date", "Date"), name: text(body, "name", "Name", 100) };
    unique(db().holidays, id || null, row.date, (h) => h.date, "date", "There is already a holiday on this date.");
    if (existing) Object.assign(existing, row);
    else db().holidays.push(row);
    audit(ctx, existing ? "update" : "create", "holiday", row.id, row.name);
    return row;
  },
  removeHoliday({ ctx, id }: Args) {
    need(ctx, "settings.manage");
    const row = find(db().holidays, id, "Holiday");
    db().holidays = db().holidays.filter((h) => h.id !== id);
    audit(ctx, "delete", "holiday", id, row.name);
  },
  audit({ ctx, query }: Args) {
    need(ctx, "audit.view");
    const rows = db().audit.filter((a) => matches(query.q, a.actor, a.entity_label) && (!query.entity_type || a.entity_type === query.entity_type)
      && (!query.date_from || a.created_at.slice(0, 10) >= String(query.date_from)) && (!query.date_to || a.created_at.slice(0, 10) <= String(query.date_to)));
    return paginate(rows, query, "-created_at");
  },
};

