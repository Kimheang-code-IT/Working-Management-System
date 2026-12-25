import type { AttendanceAction, AttendanceCorrection, AttendanceDay, AttendanceSummary, AttendanceToday, DayStatus, EmployeeRequest, LeaveBalance, LeaveType } from "@/lib/api/types";
import { addDays, clockIn, zonedIso } from "@/lib/formatters";
import { db, newId, type AttendanceRow, type BalanceRow, type EmployeeRow, type RequestRow, type StationRow } from "@/lib/mock/db";
import {
  audit, can, conflict, covers, diff, employeeRef, fail, find, forbidden, instant, invalid, isoDate, matches, nameRef, need, notify, notifyEmployee, oneOf, optional,
  paginate, text, timeOf, unique, type Args, type Ctx,
} from "@/lib/mock/core";
import { PERMISSION_TYPES, labelOf } from "@/lib/labels";

/** Attendance, leave and permission. Day statuses and balances are always worked out from the records, never stored. */

const minutes = (from: string, to: string) => Math.max(0, Math.floor((Date.parse(to) - Date.parse(from)) / 60_000));
const zone = () => db().settings.timezone;
const isoWeekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

export const scheduleOn = (date: string) =>
  db().schedules.filter((s) => s.effective_from <= date).sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0];
const holidayOn = (date: string) => db().holidays.find((h) => h.date === date);
const isWorkday = (date: string) => !!scheduleOn(date)?.work_days.includes(isoWeekday(date)) && !holidayOn(date);

const approvedOn = (employee_id: string, date: string) =>
  db().requests.filter((r) => r.employee_id === employee_id && r.status === "approved" && r.start_date <= date && date <= r.end_date);

// ── Attendance ─────────────────────────────────────────────────────────────

const stationName = (id: string | null | undefined) => db().stations.find((s) => s.id === id)?.name ?? null;

export function dayOf(ctx: Ctx, employee: EmployeeRow, date: string): AttendanceDay {
  const row = db().attendance.find((a) => a.employee_id === employee.id && a.date === date);
  const schedule = scheduleOn(date);
  const approved = approvedOn(employee.id, date);
  const leaves = approved.filter((r) => r.kind === "leave");
  const off = (part: "morning" | "afternoon") => leaves.some((r) => r.day_part === "full" || r.day_part === part);
  const fullLeave = off("morning") && off("afternoon");
  const instantOf = (time: string) => zonedIso(date, time, zone());
  const day: AttendanceDay = {
    id: row?.id ?? null, employee: { id: employee.id, name: employee.name, code: employee.code }, date, status: "day_off",
    check_in_at: row?.check_in_at ?? null, check_out_at: row?.check_out_at ?? null, worked_minutes: 0, late_minutes: 0, early_minutes: 0, excused_minutes: 0,
    check_in_station: stationName(row?.check_in_station_id), check_out_station: stationName(row?.check_out_station_id), note: row?.note ?? null, corrected: !!row && db().corrections.some((c) => c.attendance_id === row.id),
    can_correct: db().settings.attendance.allow_corrections && can(ctx, "attendance.edit") && employee.id !== ctx.employee?.id && covers(ctx, ctx.permissions["attendance.edit"], [employee.id]),
  };
  const working = isWorkday(date);
  // Half-day leave moves the expected start or end to the break.
  const start = schedule && instantOf(off("morning") && schedule.break_end ? schedule.break_end : schedule.start_time);
  const end = schedule && instantOf(off("afternoon") && schedule.break_start ? schedule.break_start : schedule.end_time);

  if (!row) {
    if (holidayOn(date)) day.status = "holiday";
    else if (!working) day.status = "day_off";
    else if (fullLeave) day.status = "on_leave";
    // Nobody is absent before their working day has ended.
    else day.status = end && ctx.now >= end ? "absent" : "not_checked_in";
    return day;
  }

  const breakOverlap = (to: string) => {
    if (!schedule?.break_start || !schedule.break_end) return 0;
    const [from, until] = [instantOf(schedule.break_start), instantOf(schedule.break_end)];
    return minutes(row.check_in_at > from ? row.check_in_at : from, to < until ? to : until);
  };
  if (row.check_out_at) day.worked_minutes = Math.max(0, minutes(row.check_in_at, row.check_out_at) - breakOverlap(row.check_out_at));

  if (working && !fullLeave && schedule && start && end) {
    const late = minutes(start, row.check_in_at);
    if (late > schedule.grace_minutes) day.late_minutes = late;
    if (row.check_out_at) day.early_minutes = minutes(row.check_out_at, end);
    // An approved permission excuses its own interval only; the recorded times stay as they are.
    for (const r of approved.filter((x) => x.kind === "permission" && x.start_time && x.end_time)) {
      const [from, until] = [instantOf(r.start_time!), instantOf(r.end_time!)];
      if (r.permission_type === "late_arrival" && from <= start) {
        const excused = Math.min(day.late_minutes, minutes(start, until));
        day.late_minutes -= excused;
        day.excused_minutes += excused;
      } else if (r.permission_type === "early_departure" && until >= end) {
        const excused = Math.min(day.early_minutes, minutes(from, end));
        day.early_minutes -= excused;
        day.excused_minutes += excused;
      }
    }
  }
  let status: DayStatus = "present";
  if (!row.check_out_at) status = date < ctx.today ? "missing_checkout" : "working";
  if (status !== "missing_checkout") {
    if (day.late_minutes) status = "late";
    else if (day.early_minutes) status = "early_departure";
  }
  day.status = status;
  return day;
}

const employedOn = (e: EmployeeRow, date: string) => e.hire_date <= date && (e.status === "active" ? true : !!e.end_date && date <= e.end_date);

function range(ctx: Ctx, query: Args["query"]): [string, string] {
  const from = query.date_from ? isoDate(query.date_from, "date_from", "From date") : ctx.today;
  const wanted = query.date_to ? isoDate(query.date_to, "date_to", "To date") : ctx.today;
  if (wanted < from) invalid("date_to", "The end date can't be before the start date.");
  if ((Date.parse(wanted) - Date.parse(from)) / 86_400_000 > 366) invalid("date_to", "Choose a range of one year or less.");
  return [from, wanted > ctx.today ? ctx.today : wanted];
}

/** One entry per employee and day, newest day first. */
export function attendanceDays(ctx: Ctx, query: Args["query"]): AttendanceDay[] {
  const scope = need(ctx, "attendance.view");
  const [from, to] = range(ctx, query);
  const people = db().employees.filter((e) => covers(ctx, scope, [e.id]) && matches(query.q, e.name, e.code) && (!query.employee_id || e.id === query.employee_id) && (!query.department_id || e.department_id === query.department_id));
  const days: AttendanceDay[] = [];
  for (let date = to; date >= from; date = addDays(date, -1)) {
    for (const e of people) {
      const recorded = db().attendance.some((a) => a.employee_id === e.id && a.date === date);
      if (!recorded && !employedOn(e, date)) continue;
      const day = dayOf(ctx, e, date);
      if (!query.status || day.status === query.status) days.push(day);
    }
  }
  return days;
}

/** Numbers of one day. People with a day off only count when they came anyway. */
export function summaryOf(all: AttendanceDay[]): Omit<AttendanceSummary, "can_record"> {
  const days = all.filter((d) => d.check_in_at || (d.status !== "holiday" && d.status !== "day_off"));
  const count = (test: (d: AttendanceDay) => boolean) => days.filter(test).length;
  return {
    expected: count((d) => d.status !== "on_leave"), present: count((d) => !!d.check_in_at), late: count((d) => d.status === "late"),
    on_leave: count((d) => d.status === "on_leave"), absent: count((d) => d.status === "absent"),
  };
}

/** What this person's next check does today, or why nothing is left to do. */
function nextAction(ctx: Ctx, employee: EmployeeRow): { action: AttendanceAction | null; reason: string } {
  if (employee.status !== "active") return { action: null, reason: "Your employee profile isn't active." };
  const day = dayOf(ctx, employee, ctx.today);
  if (day.check_out_at) return { action: null, reason: "You have already checked out today." };
  if (day.check_in_at) return { action: "check_out", reason: "" };
  if (!scheduleOn(ctx.today)) return { action: null, reason: "No work schedule yet." };
  if (day.status === "on_leave") return { action: null, reason: "You are on approved leave today." };
  return { action: "check_in", reason: "" };
}

/** Records `action` if it really is the next one; a screen that showed something else changes nothing. */
export function check(ctx: Ctx, action: AttendanceAction, station: StationRow | null): AttendanceDay {
  need(ctx, "attendance.create");
  const employee = me(ctx);
  const next = nextAction(ctx, employee);
  if (!next.action) fail(409, "attendance_closed", next.reason);
  if (next.action !== action) {
    if (action === "check_in") fail(409, "already_checked_in", "You have already checked in today. Nothing was changed.");
    fail(409, "not_checked_in", "Check in first.");
  }
  if (action === "check_in") {
    db().attendance.push({ id: newId(), employee_id: employee.id, date: ctx.today, check_in_at: ctx.now, check_out_at: null, note: null, check_in_station_id: station?.id ?? null });
  } else {
    const row = db().attendance.find((a) => a.employee_id === employee.id && a.date === ctx.today)!;
    // A second scan this soon after checking in is an accident, not the end of a working day.
    if (station && Date.parse(ctx.now) - Date.parse(row.check_in_at) < 5 * 60_000) fail(409, "too_soon", "You checked in a moment ago. Nothing was changed.");
    row.check_out_at = ctx.now;
    row.check_out_station_id = station?.id ?? null;
  }
  return dayOf(ctx, employee, ctx.today);
}

function checkByButton(ctx: Ctx, action: AttendanceAction): AttendanceDay {
  need(ctx, "attendance.create");
  if (db().settings.attendance.qr_required) fail(403, "qr_required", "Scan the attendance QR code to check in or out.");
  return check(ctx, action, null);
}

export function me(ctx: Ctx): EmployeeRow {
  return ctx.employee ?? forbidden("Your account isn't linked to an employee profile.");
}

export const attendance = {
  list({ ctx, query }: Args) {
    const days = attendanceDays(ctx, query);
    return paginate(days, query);
  },
  summary({ ctx }: Args): AttendanceSummary {
    const days = attendanceDays(ctx, { date_from: ctx.today, date_to: ctx.today });
    return { ...summaryOf(days), can_record: db().settings.attendance.allow_corrections && can(ctx, "attendance.edit") };
  },
  today({ ctx }: Args): AttendanceToday {
    need(ctx, "attendance.view");
    const schedule = scheduleOn(ctx.today);
    const { qr_enabled, qr_required, gps_required } = db().settings.attendance;
    const next = ctx.employee ? nextAction(ctx, ctx.employee) : { action: null, reason: "Your account isn't linked to an employee profile." };
    const action = can(ctx, "attendance.create") ? next.action : null;
    const day = ctx.employee ? dayOf(ctx, ctx.employee, ctx.today) : null;
    return {
      day, next_action: action, can_check_in: !qr_required && action === "check_in", can_check_out: !qr_required && action === "check_out",
      // Once there are recorded times, they say it all.
      reason: day?.check_in_at ? null : next.reason || (day?.status === "holiday" ? (holidayOn(ctx.today)?.name ?? null) : null),
      schedule: schedule ? { start_time: schedule.start_time, end_time: schedule.end_time } : null,
      qr: { enabled: qr_enabled, required: qr_required, gps_required: qr_enabled && gps_required },
    };
  },
  checkIn: ({ ctx }: Args) => checkByButton(ctx, "check_in"),
  checkOut: ({ ctx }: Args) => checkByButton(ctx, "check_out"),
  /** Corrects a day, or records one that was forgotten entirely. The times before and after are kept with the reason. */
  correct({ ctx, id, body }: Args): AttendanceDay {
    const scope = need(ctx, "attendance.edit");
    if (!db().settings.attendance.allow_corrections) forbidden("Corrections are turned off in the attendance settings.");
    const existing = id ? find(db().attendance, id, "Attendance record") : null;
    const employee = find(db().employees, existing?.employee_id ?? body.employee_id, "Employee");
    if (!covers(ctx, scope, [employee.id])) fail(404, "not_found", "Attendance record was not found.");
    if (employee.id === ctx.employee?.id) forbidden("You can't correct your own attendance.");
    const date = existing?.date ?? isoDate(body.date, "date", "Date");
    if (date > ctx.today) invalid("date", "The date can't be in the future.");
    if (!existing && db().attendance.some((a) => a.employee_id === employee.id && a.date === date)) conflict("This employee already has a record for that day.");
    if (!existing && !employedOn(employee, date)) invalid("date", "The employee wasn't employed on that day.");
    const check_in_at = instant(body.check_in_at, "check_in_at", "Check-in");
    const check_out_at = body.check_out_at ? instant(body.check_out_at, "check_out_at", "Check-out") : null;
    const dateOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zone() }).format(new Date(iso));
    if (dateOf(check_in_at) !== date) invalid("check_in_at", "Check-in must be on the same day.");
    if (check_out_at && (check_out_at <= check_in_at || dateOf(check_out_at) !== date)) invalid("check_out_at", "Check-out must be later on the same day.");
    if ((check_out_at ?? check_in_at) > ctx.now) invalid("check_out_at", "Times can't be in the future.");
    const reason = text(body, "reason", "Reason", 500);
    const row: AttendanceRow = existing ?? { id: newId(), employee_id: employee.id, date, check_in_at, check_out_at, note: null };
    db().corrections.unshift({
      id: newId(), attendance_id: row.id, old_check_in_at: existing?.check_in_at ?? null, old_check_out_at: existing?.check_out_at ?? null,
      new_check_in_at: check_in_at, new_check_out_at: check_out_at, reason, corrected_by: ctx.user.name, created_at: ctx.now,
    });
    const before = { check_in_at: existing?.check_in_at ?? null, check_out_at: existing?.check_out_at ?? null };
    if (existing) Object.assign(row, { check_in_at, check_out_at });
    else db().attendance.push(row);
    audit(ctx, "correct", "attendance", row.id, `${employee.name}, ${date}`, { reason, changes: diff(before, { check_in_at, check_out_at }, ["check_in_at", "check_out_at"]) });
    return dayOf(ctx, employee, date);
  },
  corrections({ ctx, id }: Args): AttendanceCorrection[] {
    const row = find(db().attendance, id, "Attendance record");
    if (!covers(ctx, need(ctx, "attendance.view"), [row.employee_id])) fail(404, "not_found", "Attendance record was not found.");
    return db().corrections.filter((c) => c.attendance_id === id).map(({ attendance_id: _id, ...rest }) => rest);
  },
};

// ── Leave types and balances ───────────────────────────────────────────────

function balanceOut(row: BalanceRow): LeaveBalance {
  const sum = (status: RequestRow["status"]) => db().requests
    .filter((r) => r.kind === "leave" && r.status === status && r.employee_id === row.employee_id && r.leave_type_id === row.leave_type_id && r.start_date.startsWith(String(row.year)))
    .reduce((total, r) => total + r.days, 0);
  const [used, pending] = [sum("approved"), sum("pending")];
  return {
    id: row.id, employee: employeeRef(row.employee_id)!, leave_type: nameRef(db().leave_types, row.leave_type_id)!, year: row.year,
    entitled: row.entitled, used, pending, remaining: row.entitled - used - pending,
  };
}
const balanceFor = (employee_id: string, leave_type_id: string, year: number) =>
  db().balances.find((b) => b.employee_id === employee_id && b.leave_type_id === leave_type_id && b.year === year);

export const leave = {
  types: ({ ctx }: Args): LeaveType[] => {
    void ctx;
    return db().leave_types;
  },
  saveType({ ctx, id, body }: Args): LeaveType {
    need(ctx, "settings.manage");
    const existing = id ? find(db().leave_types, id, "Leave type") : null;
    const name = text(body, "name", "Name", 60);
    unique(db().leave_types, id || null, name, (t) => t.name, "name", "A leave type with this name already exists.");
    const days_per_year = Number(body.days_per_year ?? 0);
    if (!(days_per_year >= 0 && days_per_year <= 366) || days_per_year * 2 !== Math.trunc(days_per_year * 2)) invalid("days_per_year", "Use whole or half days, up to 366.");
    const row: LeaveType = { id: id || newId(), name, is_paid: body.is_paid === true, track_balance: body.track_balance === true, days_per_year, is_active: body.is_active !== false };
    if (existing) Object.assign(existing, row);
    else db().leave_types.push(row);
    if (row.track_balance && row.is_active) {
      // Everyone gets a balance; ones that exist are never changed here.
      const year = Number(ctx.today.slice(0, 4));
      for (const e of db().employees.filter((x) => x.status === "active")) {
        if (!balanceFor(e.id, row.id, year)) db().balances.push({ id: newId(), employee_id: e.id, leave_type_id: row.id, year, entitled: days_per_year });
      }
    }
    audit(ctx, existing ? "update" : "create", "leave_type", row.id, row.name);
    return row;
  },
  balances({ ctx, query }: Args) {
    const scope = need(ctx, "requests.view");
    const year = Number(query.year ?? ctx.today.slice(0, 4));
    const rows = db().balances.filter((b) => b.year === year && covers(ctx, scope, [b.employee_id]) && (!query.employee_id || b.employee_id === query.employee_id)).map(balanceOut)
      .filter((b) => matches(query.q, b.employee.name));
    return paginate(rows, query, "employee");
  },
  adjust({ ctx, id, body }: Args): LeaveBalance {
    need(ctx, "requests.manage");
    const row = find(db().balances, id, "Leave balance");
    if (row.employee_id === ctx.employee?.id) forbidden("You can't adjust your own balance.");
    const entitled = Number(body.entitled);
    if (!(entitled >= 0 && entitled <= 366) || entitled * 2 !== Math.trunc(entitled * 2)) invalid("entitled", "Use whole or half days, up to 366.");
    const { used, pending, employee, leave_type } = balanceOut(row);
    if (entitled < used + pending) invalid("entitled", `${used + pending} days are already used or requested.`);
    const reason = text(body, "reason", "Reason", 500);
    const before = { entitled: row.entitled };
    row.entitled = entitled;
    audit(ctx, "adjust", "leave_balance", row.id, `${employee.name}: ${leave_type.name} ${row.year}`, { reason, changes: diff(before, row, ["entitled"]) });
    return balanceOut(row);
  },
};

// ── Requests ───────────────────────────────────────────────────────────────

function mayDecide(ctx: Ctx, r: RequestRow): boolean {
  if (!can(ctx, "requests.approve") || r.employee_id === ctx.employee?.id) return false;
  return covers(ctx, ctx.permissions["requests.approve"], [r.employee_id]) || (!!ctx.employee && r.approver_id === ctx.employee.id);
}
function requestOut(ctx: Ctx, r: RequestRow): EmployeeRequest {
  const mine = r.employee_id === ctx.employee?.id;
  const { employee_id, leave_type_id, approver_id, decided_by, ...rest } = r;
  return {
    ...rest, employee: employeeRef(employee_id)!, leave_type: nameRef(db().leave_types, leave_type_id), approver: employeeRef(approver_id), decided_by: employeeRef(decided_by)?.name ?? decided_by,
    can_decide: r.status === "pending" && mayDecide(ctx, r), can_cancel: (r.status === "pending" && (mine || mayDecide(ctx, r))) || (r.status === "approved" && mayDecide(ctx, r)),
  };
}
const requestLabel = (r: RequestRow) => (r.kind === "leave" ? (nameRef(db().leave_types, r.leave_type_id)?.name ?? "Leave") : labelOf(r.permission_type!));
const summary = (r: RequestRow) => (r.kind === "leave" ? `${requestLabel(r)}, ${r.days} ${r.days === 1 ? "day" : "days"}` : `${requestLabel(r)}, ${r.start_time}–${r.end_time}`);

export function visibleRequests(ctx: Ctx, query: Args["query"] = {}): EmployeeRequest[] {
  const scope = need(ctx, "requests.view");
  return db().requests
    .filter((r) => (covers(ctx, scope, [r.employee_id]) || (!!ctx.employee && r.approver_id === ctx.employee.id)) && (!query.status || r.status === query.status) && (!query.kind || r.kind === query.kind)
      && (!query.employee_id || r.employee_id === query.employee_id) && (!query.date_from || r.end_date >= String(query.date_from)) && (!query.date_to || r.start_date <= String(query.date_to)))
    .map((r) => requestOut(ctx, r))
    .filter((r) => matches(query.q, r.employee.name, r.reason) && (query.mine !== true || r.employee.id === ctx.employee?.id) && (query.to_decide !== true || r.can_decide));
}

/** Scheduled working days in a period; days off and holidays cost nothing. */
export function leaveDays(start: string, end: string, part: RequestRow["day_part"]): number {
  let days = 0;
  for (let date = start; date <= end; date = addDays(date, 1)) if (isWorkday(date)) days += 1;
  return part === "full" ? days : days * 0.5;
}

function overlaps(a: RequestRow, b: RequestRow): boolean {
  if (a.start_date > b.end_date || b.start_date > a.end_date) return false;
  if (a.kind === "permission" && b.kind === "permission") return a.start_time! < b.end_time! && b.start_time! < a.end_time!;
  if (a.kind === "leave" && b.kind === "leave") return a.day_part === "full" || b.day_part === "full" || a.day_part === b.day_part;
  const [off, short] = a.kind === "leave" ? [a, b] : [b, a];
  if (off.day_part === "full") return true;
  const schedule = scheduleOn(short.start_date);
  return off.day_part === "morning" ? short.start_time! < (schedule?.break_start ?? "12:00") : short.end_time! > (schedule?.break_end ?? "13:00");
}

export const requests = {
  list: ({ ctx, query }: Args) => paginate(visibleRequests(ctx, query), query, "-created_at"),
  get: ({ ctx, id }: Args): EmployeeRequest => visibleRequests(ctx).find((r) => r.id === id) ?? fail(404, "not_found", "Request was not found."),
  /** What a leave would cost, for the form. */
  days({ ctx, query }: Args) {
    need(ctx, "requests.create");
    const [start, end] = [isoDate(query.start_date, "start_date", "Start date"), isoDate(query.end_date, "end_date", "End date")];
    if (end < start || Date.parse(end) - Date.parse(start) > 366 * 86_400_000) return { days: 0 };
    return { days: leaveDays(start, end, oneOf(["full", "morning", "afternoon"] as const, query.day_part ?? "full", "day_part")) };
  },
  create({ ctx, body }: Args): EmployeeRequest {
    need(ctx, "requests.create");
    const employee = me(ctx);
    if (employee.status !== "active") forbidden("Your employee profile isn't active.");
    const kind = oneOf(["leave", "permission"] as const, body.kind, "kind");
    const start_date = isoDate(body.start_date, "start_date", "Start date");
    const row: RequestRow = {
      id: newId(), kind, employee_id: employee.id, leave_type_id: null, permission_type: null, start_date, end_date: start_date, day_part: "full", start_time: null, end_time: null, days: 0,
      reason: text(body, "reason", "Reason", 1000), status: "pending", approver_id: employee.manager_id, decided_by: null, decided_at: null, decision_note: null, created_at: ctx.now,
    };
    if (kind === "leave") {
      const type = find(db().leave_types, body.leave_type_id, "Leave type");
      if (!type.is_active) invalid("leave_type_id", "This leave type isn't used any more.");
      row.leave_type_id = type.id;
      row.day_part = oneOf(["full", "morning", "afternoon"] as const, body.day_part ?? "full", "day_part");
      row.end_date = row.day_part === "full" ? isoDate(body.end_date, "end_date", "End date") : start_date;
      if (row.end_date < start_date) invalid("end_date", "The end date can't be before the start date.");
      if (row.end_date.slice(0, 4) !== start_date.slice(0, 4)) invalid("end_date", "Send one request for each calendar year.");
      row.days = leaveDays(start_date, row.end_date, row.day_part);
      if (!row.days) invalid("start_date", "There are no working days in this period.");
      if (type.track_balance) {
        const balance = balanceFor(employee.id, type.id, Number(start_date.slice(0, 4)));
        const left = balance ? balanceOut(balance).remaining : 0;
        if (row.days > left) invalid("leave_type_id", `You have ${left} ${left === 1 ? "day" : "days"} of ${type.name.toLowerCase()} left; this needs ${row.days}.`);
      }
    } else {
      row.permission_type = oneOf(PERMISSION_TYPES, body.permission_type, "permission_type");
      if (!isWorkday(start_date)) invalid("start_date", "This isn't a working day.");
      row.start_time = timeOf(body.start_time, "start_time");
      row.end_time = timeOf(body.end_time, "end_time");
      if (row.end_time <= row.start_time) invalid("end_time", "The end time must be after the start time.");
      const schedule = scheduleOn(start_date)!;
      if (row.start_time < schedule.start_time || row.end_time > schedule.end_time) invalid("end_time", `Choose times within working hours (${schedule.start_time}–${schedule.end_time}).`);
      if (row.permission_type === "late_arrival" && row.start_time !== schedule.start_time) invalid("start_time", `A late arrival starts when work starts (${schedule.start_time}).`);
      if (row.permission_type === "early_departure" && row.end_time !== schedule.end_time) invalid("end_time", `An early departure ends when work ends (${schedule.end_time}).`);
    }
    if (db().requests.some((r) => r.employee_id === employee.id && (r.status === "pending" || r.status === "approved") && overlaps(r, row))) {
      invalid("start_date", "You already have a request for this time.");
    }
    db().requests.push(row);
    audit(ctx, "create", "request", row.id, `${employee.name}: ${requestLabel(row)}`);
    const title = `${labelOf(kind)} request from ${employee.name}`;
    if (row.approver_id) notifyEmployee(row.approver_id, "request_submitted", `request:${row.id}`, title, summary(row), "/requests");
    // Without a manager, everyone who may approve all requests hears about it.
    else {
      for (const u of db().users.filter((x) => x.id !== ctx.user.id && db().roles.some((r) => x.role_ids.includes(r.id) && r.permissions["requests.approve"] === "all"))) {
        notify(u.id, "request_submitted", `request:${row.id}`, title, summary(row), "/requests");
      }
    }
    return requestOut(ctx, row);
  },
  decide(status: "approved" | "rejected") {
    return ({ ctx, id, body }: Args): EmployeeRequest => {
      need(ctx, "requests.approve");
      const row = find(db().requests, id, "Request");
      if (row.employee_id === ctx.employee?.id) forbidden("You can't decide your own request.");
      if (!mayDecide(ctx, row)) fail(404, "not_found", "Request was not found.");
      if (row.status !== "pending") conflict(`This request is already ${labelOf(row.status).toLowerCase()}.`);
      const note = optional(body.note, "note", 500);
      if (status === "rejected" && !note) invalid("note", "Say why the request is rejected.");
      const type = db().leave_types.find((t) => t.id === row.leave_type_id);
      if (status === "approved" && type?.track_balance) {
        const balance = balanceFor(row.employee_id, type.id, Number(row.start_date.slice(0, 4)));
        // This request is already part of "pending", so the balance may reach 0 but not go below.
        if (!balance || balanceOut(balance).remaining < 0) conflict("There isn't enough leave left for this request.");
      }
      Object.assign(row, { status, decided_by: ctx.employee?.id ?? ctx.user.name, decided_at: ctx.now, decision_note: note });
      audit(ctx, status === "approved" ? "approve" : "reject", "request", row.id, `${employeeRef(row.employee_id)?.name}: ${requestLabel(row)}`, { reason: note });
      notifyEmployee(row.employee_id, "request_decided", `request:${row.id}:${status}`, `${labelOf(row.kind)} request ${status}`, note ? `${summary(row)}. ${note}` : summary(row), "/requests");
      return requestOut(ctx, row);
    };
  },
  /** Cancelling an approved leave gives the days back, because balances only count approved requests. */
  cancel({ ctx, id, body }: Args): EmployeeRequest {
    need(ctx, "requests.view");
    const row = find(db().requests, id, "Request");
    const mine = row.employee_id === ctx.employee?.id;
    if (!mine && !mayDecide(ctx, row)) fail(404, "not_found", "Request was not found.");
    if (row.status !== "pending" && row.status !== "approved") conflict(`This request is already ${labelOf(row.status).toLowerCase()}.`);
    if (row.status === "approved" && !mayDecide(ctx, row)) forbidden("Ask your manager to cancel an approved request.");
    const note = optional(body.note, "note", 500);
    if (row.status === "approved" && !note) invalid("note", "Say why the approved request is cancelled.");
    row.status = "cancelled";
    if (note) row.decision_note = note;
    audit(ctx, "cancel", "request", row.id, `${employeeRef(row.employee_id)?.name}: ${requestLabel(row)}`, { reason: note });
    if (!mine) notifyEmployee(row.employee_id, "request_decided", `request:${row.id}:cancelled`, `${labelOf(row.kind)} request cancelled`, note ? `${summary(row)}. ${note}` : summary(row), "/requests");
    return requestOut(ctx, row);
  },
};

/** Reminders a scheduled command creates on the real server; the mock does it when notifications are read. */
export function attendanceReminders(ctx: Ctx): void {
  if (!db().settings.modules.attendance || !ctx.employee) return;
  for (const row of db().attendance.filter((a) => a.employee_id === ctx.employee!.id && !a.check_out_at && a.date < ctx.today && a.date >= addDays(ctx.today, -7))) {
    notify(ctx.user.id, "missing_checkout", `checkout:${row.id}`, "Missing check-out", `You checked in at ${clockIn(row.check_in_at, zone())} on ${row.date} but didn't check out.`, "/attendance");
  }
}
