import type { Activity, Dashboard, Report, ReportColumn, ReportType, TaskStatus } from "@/lib/api/types";
import { addDays, zonedIso } from "@/lib/formatters";
import { TASK_STATUSES, labelOf } from "@/lib/labels";
import { db } from "@/lib/mock/db";
import { can, covers, fail, forbidden, need, paginate, type Args, type Ctx } from "@/lib/mock/core";
import { visibleDocuments } from "@/lib/mock/drive";
import { employees } from "@/lib/mock/people";
import { attendanceDays, dayOf, summaryOf, visibleRequests } from "@/lib/mock/time";
import { visibleMeetings, visibleProjects, visibleTasks } from "@/lib/mock/work";

/** Dashboard and reports: always counted from the same scoped lists the other screens show. */

export function dashboard({ ctx }: Args): Dashboard {
  const zone = db().settings.timezone;
  const projects = can(ctx, "projects.view") ? visibleProjects(ctx) : null;
  const tasks = can(ctx, "tasks.view") ? visibleTasks(ctx) : null;
  const requests = can(ctx, "requests.view") ? visibleRequests(ctx) : null;
  const meetings = can(ctx, "meetings.view") ? visibleMeetings(ctx, { status: "scheduled" }) : null;
  const open = tasks?.filter((t) => t.status !== "done" && t.status !== "cancelled") ?? [];
  const running = projects?.filter((p) => p.status === "active") ?? [];
  const pending = requests?.filter((r) => r.status === "pending") ?? [];
  const byDue = <T extends { due_date: string | null }>(a: T, b: T) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999");
  const [dayStart, dayEnd] = [zonedIso(ctx.today, "00:00", zone), zonedIso(addDays(ctx.today, 1), "00:00", zone)];
  return {
    projects: projects && { active: running.length, overdue: projects.filter((p) => p.is_overdue).length, items: [...running].sort(byDue).slice(0, 5) },
    tasks: tasks && {
      open: open.length, overdue: tasks.filter((t) => t.is_overdue).length, due_soon: [...open].filter((t) => t.due_date).sort(byDue).slice(0, 6),
      by_status: Object.fromEntries(TASK_STATUSES.map((s) => [s, tasks.filter((t) => t.status === s).length])) as Record<TaskStatus, number>,
    },
    attendance: can(ctx, "attendance.view") ? attendanceSummary(ctx) : null,
    requests: requests && { pending: pending.length, items: [...pending].sort((a, b) => Number(b.can_decide) - Number(a.can_decide) || a.start_date.localeCompare(b.start_date)).slice(0, 5) },
    meetings: meetings && {
      today: meetings.filter((m) => m.start_at >= dayStart && m.start_at < dayEnd).length,
      items: meetings.filter((m) => m.end_at >= ctx.now).sort((a, b) => a.start_at.localeCompare(b.start_at)).slice(0, 5),
    },
    activity: recentActivity(ctx),
  };
}

function attendanceSummary(ctx: Ctx): NonNullable<Dashboard["attendance"]> {
  const people = db().employees.filter((e) => e.status === "active" && covers(ctx, ctx.permissions["attendance.view"], [e.id]));
  const today = people.map((e) => dayOf(ctx, e, ctx.today));
  const past = attendanceDays(ctx, { date_from: addDays(ctx.today, -11), date_to: ctx.today });
  const dates = [...new Set(past.filter((d) => d.status !== "holiday" && d.status !== "day_off").map((d) => d.date))].slice(0, 7).reverse();
  return {
    ...summaryOf(today),
    week: dates.map((date) => {
      const days = past.filter((d) => d.date === date);
      const late = days.filter((d) => d.status === "late").length;
      return { date, present: days.filter((d) => d.check_in_at).length - late, late, absent: days.filter((d) => d.status === "absent").length };
    }),
  };
}

/** Only events about records this person can open; everything for those who may read the audit history. */
function recentActivity(ctx: Ctx): Activity[] {
  const seen: Record<string, Set<string>> = {
    project: new Set(can(ctx, "projects.view") ? visibleProjects(ctx, { archived: "all" }).map((p) => p.id) : []), task: new Set(can(ctx, "tasks.view") ? visibleTasks(ctx).map((t) => t.id) : []),
    meeting: new Set(can(ctx, "meetings.view") ? visibleMeetings(ctx).map((m) => m.id) : []), request: new Set(can(ctx, "requests.view") ? visibleRequests(ctx).map((r) => r.id) : []),
  };
  return [...db().audit].filter((a) => ctx.permissions["audit.view"] || seen[a.entity_type]?.has(a.entity_id)).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 8)
    .map(({ id, actor, action, entity_type, entity_label, created_at }) => ({ id, actor, action, entity_type, label: entity_label, created_at }));
}

// ── Reports ────────────────────────────────────────────────────────────────

type Cell = string | number | null;
type Built = { title: string; columns: ReportColumn[]; rows: Record<string, Cell>[]; summary: Report["summary"] };
const col = (key: string, label: string, type: ReportColumn["type"] = "text"): ReportColumn => ({ key, label, type });
const count = <T,>(rows: T[], test: (row: T) => boolean) => rows.filter(test).length;
const total = <T,>(rows: T[], value: (row: T) => number) => rows.reduce((sum, row) => sum + value(row), 0);

function build(ctx: Ctx, type: ReportType, query: Args["query"]): Built {
  const { date_from, date_to, status, department_id, project_id, employee_id } = query;
  // Department filters apply to the employee a row is about.
  const inDepartment = (id: string | undefined) => !department_id || db().employees.some((e) => e.id === id && e.department_id === department_id);
  switch (type) {
    case "projects": {
      const rows = visibleProjects(ctx, { archived: "all", status, date_from, date_to }).filter((p) => inDepartment(p.manager.id));
      return {
        title: "Projects", summary: [{ label: "Projects", value: rows.length }, { label: "Completed", value: count(rows, (p) => p.status === "completed") }, { label: "Overdue", value: count(rows, (p) => p.is_overdue) }],
        columns: [col("code", "Code"), col("name", "Project"), col("manager", "Manager"), col("status", "Status", "status"), col("priority", "Priority", "status"), col("start_date", "Start", "date"), col("due_date", "Due", "date"), col("tasks_done", "Tasks done", "number"), col("tasks_total", "Tasks", "number"), col("progress", "Progress", "percent")],
        rows: rows.map((p) => ({ code: p.code, name: p.name, manager: p.manager.name, status: p.status, priority: p.priority, start_date: p.start_date, due_date: p.due_date, tasks_done: p.tasks_done, tasks_total: p.tasks_total, progress: p.progress })),
      };
    }
    case "tasks": {
      const rows = visibleTasks(ctx, { status, project_id, assignee_id: employee_id, date_from, date_to }).filter((t) => inDepartment(t.assignee?.id));
      return {
        title: "Tasks", summary: [{ label: "Tasks", value: rows.length }, { label: "Done", value: count(rows, (t) => t.status === "done") }, { label: "Overdue", value: count(rows, (t) => t.is_overdue) }],
        columns: [col("code", "Code"), col("title", "Task"), col("project", "Project"), col("assignee", "Assignee"), col("status", "Status", "status"), col("priority", "Priority", "status"), col("due_date", "Due", "date"), col("completed_at", "Completed", "datetime")],
        rows: rows.map((t) => ({ code: t.code, title: t.title, project: t.project.name, assignee: t.assignee?.name ?? null, status: t.status, priority: t.priority, due_date: t.due_date, completed_at: t.completed_at })),
      };
    }
    case "employees": {
      const rows = employees.visible(ctx, { status, department_id }).filter((e) => (!date_from || e.hire_date >= String(date_from)) && (!date_to || e.hire_date <= String(date_to)));
      return {
        title: "Employees", summary: [{ label: "Employees", value: rows.length }, { label: "Active", value: count(rows, (e) => e.status === "active") }, { label: "Resigned", value: count(rows, (e) => e.status === "resigned") }],
        columns: [col("code", "Code"), col("name", "Name"), col("department", "Department"), col("position", "Position"), col("manager", "Manager"), col("hire_date", "Hired", "date"), col("status", "Status", "status")],
        rows: rows.map((e) => ({ code: e.code, name: e.name, department: e.department?.name ?? null, position: e.position?.name ?? null, manager: e.manager?.name ?? null, hire_date: e.hire_date, status: e.status })),
      };
    }
    case "attendance": {
      const rows = attendanceDays(ctx, { date_from: date_from ?? addDays(ctx.today, -30), date_to, status, department_id, employee_id }).filter((d) => status || (d.status !== "day_off" && d.status !== "holiday"));
      return {
        title: "Attendance",
        summary: [{ label: "Days recorded", value: count(rows, (d) => !!d.check_in_at) }, { label: "Late", value: count(rows, (d) => d.late_minutes > 0) }, { label: "Absent", value: count(rows, (d) => d.status === "absent") }, { label: "Hours worked", value: Math.round(total(rows, (d) => d.worked_minutes) / 60) }],
        columns: [col("date", "Date", "date"), col("code", "Code"), col("employee", "Employee"), col("status", "Status", "status"), col("check_in_at", "Check-in", "datetime"), col("check_out_at", "Check-out", "datetime"), col("worked_minutes", "Minutes worked", "number"), col("late_minutes", "Minutes late", "number"), col("early_minutes", "Minutes left early", "number")],
        rows: rows.map((d) => ({ date: d.date, code: d.employee.code, employee: d.employee.name, status: d.status, check_in_at: d.check_in_at, check_out_at: d.check_out_at, worked_minutes: d.worked_minutes, late_minutes: d.late_minutes, early_minutes: d.early_minutes })),
      };
    }
    case "requests": {
      const rows = visibleRequests(ctx, { status, employee_id, date_from, date_to }).filter((r) => inDepartment(r.employee.id)).sort((a, b) => b.start_date.localeCompare(a.start_date));
      return {
        title: "Leave & Permission",
        summary: [{ label: "Requests", value: rows.length }, { label: "Approved", value: count(rows, (r) => r.status === "approved") }, { label: "Leave days approved", value: total(rows, (r) => (r.status === "approved" ? r.days : 0)) }],
        columns: [col("employee", "Employee"), col("kind", "Kind", "status"), col("type", "Type"), col("start_date", "From", "date"), col("end_date", "To", "date"), col("days", "Days", "number"), col("time", "Time"), col("status", "Status", "status"), col("decided_by", "Decided by")],
        rows: rows.map((r) => ({ employee: r.employee.name, kind: r.kind, type: r.leave_type?.name ?? labelOf(r.permission_type ?? ""), start_date: r.start_date, end_date: r.end_date, days: r.days, time: r.start_time ? `${r.start_time}–${r.end_time}` : null, status: r.status, decided_by: r.decided_by })),
      };
    }
    case "documents": {
      const rows = visibleDocuments(ctx).filter((d) => (!date_from || d.created_at.slice(0, 10) >= String(date_from)) && (!date_to || d.created_at.slice(0, 10) <= String(date_to)));
      return {
        title: "Documents", summary: [{ label: "Documents", value: rows.length }, { label: "Shared", value: count(rows, (d) => d.shared) }, { label: "Size (MB)", value: Math.round((total(rows, (d) => d.size_bytes) / 1_048_576) * 10) / 10 }],
        columns: [col("name", "Name"), col("owner", "Owner"), col("folder", "Folder"), col("size_kb", "Size (KB)", "number"), col("created_at", "Uploaded", "datetime"), col("updated_at", "Changed", "datetime")],
        rows: rows.map((d) => ({ name: d.name, owner: d.owner.name, folder: db().folders.find((f) => f.id === d.parent_id)?.name ?? null, size_kb: Math.ceil(d.size_bytes / 1024), created_at: d.created_at, updated_at: d.updated_at })),
      };
    }
    case "meetings": {
      const rows = visibleMeetings(ctx, { status, project_id, date_from, date_to }).filter((m) => inDepartment(m.organizer.id)).sort((a, b) => b.start_at.localeCompare(a.start_at));
      return {
        title: "Meetings", summary: [{ label: "Meetings", value: rows.length }, { label: "Completed", value: count(rows, (m) => m.status === "completed") }, { label: "Action items", value: total(rows, (m) => m.action_items.length) }],
        columns: [col("title", "Meeting"), col("organizer", "Organizer"), col("project", "Project"), col("start_at", "Start", "datetime"), col("end_at", "End", "datetime"), col("participants", "Participants", "number"), col("actions", "Action items", "number"), col("status", "Status", "status")],
        rows: rows.map((m) => ({ title: m.title, organizer: m.organizer.name, project: m.project?.name ?? null, start_at: m.start_at, end_at: m.end_at, participants: m.participants.length + 1, actions: m.action_items.length, status: m.status })),
      };
    }
    default:
      return fail(404, "not_found", "Report was not found.");
  }
}

export function report({ ctx, id, query }: Args): Report {
  need(ctx, "reports.view");
  const { rows, ...rest } = build(ctx, id as ReportType, query);
  return { ...rest, ...paginate(rows, query) };
}

/** Same filters and access as the preview, but every row. */
export function reportForExport({ ctx, id, query }: Args): Built {
  need(ctx, "reports.view");
  if (!can(ctx, "reports.export")) forbidden("You don't have permission to export reports.");
  return build(ctx, id as ReportType, query);
}
