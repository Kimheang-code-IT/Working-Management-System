import type { ActionItem, Meeting, MeetingConflict, Project, Task } from "@/lib/api/types";
import { MEETING_STATUSES, PRIORITIES, PROJECT_STATUSES, TASK_STATUSES } from "@/lib/labels";
import { db, newId, type ActionItemRow, type MeetingRow, type ProjectRow, type TaskRow } from "@/lib/mock/db";
import {
  activeEmployee, audit, can, conflict, covers, diff, employeeRef, fail, find, forbidden, instant, invalid, matches, nameRef, need, notify, notifyEmployee, oneOf, optional, optionalDate,
  paginate, text, unique, type Args, type Ctx,
} from "@/lib/mock/core";

/** Projects, tasks, meetings and action items. */

const people = (p: ProjectRow) => [p.manager_id, ...p.member_ids];

// ── Projects ───────────────────────────────────────────────────────────────

const canEditProject = (ctx: Ctx, p: ProjectRow) => can(ctx, "projects.edit") && covers(ctx, ctx.permissions["projects.edit"], [p.manager_id]);
const seesProject = (ctx: Ctx, p: ProjectRow) => can(ctx, "projects.view") && covers(ctx, ctx.permissions["projects.view"], people(p));

function projectOut(ctx: Ctx, p: ProjectRow): Project {
  const counted = db().tasks.filter((t) => t.project_id === p.id && t.status !== "cancelled");
  const done = counted.filter((t) => t.status === "done").length;
  const { manager_id, member_ids, created_at: _created, next_task: _next, ...rest } = p;
  return {
    ...rest, manager: employeeRef(manager_id)!, members: member_ids.map((id) => employeeRef(id)!).filter(Boolean),
    progress: counted.length ? Math.round((done / counted.length) * 100) : 0, tasks_done: done, tasks_total: counted.length,
    is_overdue: !!p.due_date && p.due_date < ctx.today && p.status !== "completed" && p.status !== "cancelled", can_edit: canEditProject(ctx, p),
  };
}

export function visibleProjects(ctx: Ctx, query: Args["query"] = {}): Project[] {
  need(ctx, "projects.view");
  return db().projects
    .filter((p) => seesProject(ctx, p) && (query.archived === "all" || !!p.archived_at === (query.archived === true || query.archived === "true")))
    .map((p) => projectOut(ctx, p))
    .filter((p) => matches(query.q, p.name, p.code) && (!query.status || p.status === query.status) && (!query.priority || p.priority === query.priority) && (!query.manager_id || p.manager.id === query.manager_id)
      && (query.overdue !== true || p.is_overdue) && (!query.date_from || !p.due_date || p.due_date >= String(query.date_from)) && (!query.date_to || !p.start_date || p.start_date <= String(query.date_to)));
}

function getProject(ctx: Ctx, id: unknown): ProjectRow {
  const row = find(db().projects, id, "Project");
  return seesProject(ctx, row) ? row : fail(404, "not_found", "Project was not found.");
}
function editableProject(ctx: Ctx, id: unknown): ProjectRow {
  need(ctx, "projects.edit");
  const row = getProject(ctx, id);
  return canEditProject(ctx, row) ? row : forbidden();
}

function memberIds(value: unknown, manager_id: string, current: string[] = []): string[] {
  const ids = [...new Set(Array.isArray(value) ? value.map(String) : [])].filter((id) => id !== manager_id);
  // People who left may stay on the projects they worked on.
  return ids.map((id) => (current.includes(id) ? id : activeEmployee(id, "member_ids").id));
}

function projectFields(ctx: Ctx, body: Args["body"], row: ProjectRow): ProjectRow {
  const next = { ...row };
  if ("code" in body || !row.code) {
    next.code = text(body, "code", "Code", 12).toUpperCase();
    if (!/^[A-Z0-9-]+$/.test(next.code)) invalid("code", "Use letters, numbers and dashes.");
    unique(db().projects, row.id, next.code, (p) => p.code, "code", "Another project has this code.");
  }
  if ("name" in body || !row.name) next.name = text(body, "name", "Name", 120);
  if ("description" in body) next.description = optional(body.description, "description");
  if ("priority" in body) next.priority = oneOf(PRIORITIES, body.priority, "priority");
  if ("start_date" in body) next.start_date = optionalDate(body.start_date, "start_date", "Start date");
  if ("due_date" in body) next.due_date = optionalDate(body.due_date, "due_date", "Due date");
  if (next.start_date && next.due_date && next.due_date < next.start_date) invalid("due_date", "The due date can't be before the start date.");
  if ("manager_id" in body && body.manager_id !== row.manager_id) next.manager_id = activeEmployee(body.manager_id, "manager_id").id;
  if ("member_ids" in body) next.member_ids = memberIds(body.member_ids, next.manager_id, row.member_ids);
  if ("status" in body && body.status !== row.status) {
    next.status = oneOf(PROJECT_STATUSES, body.status, "status");
    if (next.status === "completed") {
      const open = db().tasks.filter((t) => t.project_id === row.id && t.status !== "done" && t.status !== "cancelled").length;
      if (open) conflict(open === 1 ? "1 task is still open. Finish or cancel it first." : `${open} tasks are still open. Finish or cancel them first.`);
    }
    next.completed_at = next.status === "completed" ? ctx.now : null;
  }
  // Someone with open tasks can't silently drop off the project.
  const gone = people(row).filter((id) => id && !people(next).includes(id));
  const busy = gone.find((id) => db().tasks.some((t) => t.project_id === row.id && t.assignee_id === id && t.status !== "done" && t.status !== "cancelled"));
  if (busy) conflict(`${employeeRef(busy)?.name} still has open tasks in this project. Reassign them first.`);
  return next;
}

export const projects = {
  list: ({ ctx, query }: Args) => paginate(visibleProjects(ctx, query), query, "name"),
  get: ({ ctx, id }: Args) => {
    need(ctx, "projects.view");
    return projectOut(ctx, getProject(ctx, id));
  },
  create({ ctx, body }: Args): Project {
    need(ctx, "projects.create");
    const row = projectFields(ctx, { priority: "medium", status: "planning", ...body, manager_id: body.manager_id ?? ctx.employee?.id }, {
      id: newId(), code: "", name: "", description: null, manager_id: "", member_ids: [], status: "planning", priority: "medium", start_date: null, due_date: null,
      completed_at: null, archived_at: null, created_at: ctx.now, next_task: 1,
    });
    if (row.status === "completed" || row.status === "cancelled") invalid("status", "A new project can't be closed already.");
    // A manager limited to their team can't create projects they couldn't manage.
    if (ctx.permissions["projects.edit"] && !covers(ctx, ctx.permissions["projects.edit"], [row.manager_id])) invalid("manager_id", "Choose yourself or someone in your team.");
    db().projects.push(row);
    audit(ctx, "create", "project", row.id, row.name);
    return projectOut(ctx, row);
  },
  update({ ctx, id, body }: Args): Project {
    const row = editableProject(ctx, id);
    if (row.archived_at) conflict("Restore the project from the archive before changing it.");
    const before = { ...row };
    const next = projectFields(ctx, body, row);
    if (next.manager_id !== row.manager_id && !covers(ctx, ctx.permissions["projects.edit"], [next.manager_id])) invalid("manager_id", "Choose yourself or someone in your team.");
    Object.assign(row, next);
    const action = row.status === "completed" && before.status !== "completed" ? "complete" : "update";
    audit(ctx, action, "project", row.id, row.name, { changes: diff(before, row, ["code", "name", "manager_id", "member_ids", "status", "priority", "start_date", "due_date"]) });
    return projectOut(ctx, row);
  },
  members: (args: Args) => projects.update({ ...args, body: { member_ids: args.body.member_ids } }),
  archive: (archived: boolean) => ({ ctx, id }: Args): Project => {
    const row = editableProject(ctx, id);
    if (archived && row.status !== "completed" && row.status !== "cancelled") conflict("Complete or cancel the project before archiving it.");
    row.archived_at = archived ? ctx.now : null;
    audit(ctx, archived ? "archive" : "unarchive", "project", row.id, row.name);
    return projectOut(ctx, row);
  },
  remove({ ctx, id }: Args): void {
    need(ctx, "projects.delete");
    const row = getProject(ctx, id);
    if (db().tasks.some((t) => t.project_id === id) || db().meetings.some((m) => m.project_id === id)) conflict("This project has tasks or meetings. Archive it instead.");
    if (db().links.some((l) => l.target_id === id) || db().grants.some((g) => g.subject_id === id)) conflict("Documents are linked to or shared with this project. Remove them first.");
    db().projects = db().projects.filter((p) => p.id !== id);
    audit(ctx, "delete", "project", id, row.name);
  },
};

// ── Tasks ──────────────────────────────────────────────────────────────────

const projectOf = (t: TaskRow) => db().projects.find((p) => p.id === t.project_id)!;

/** "team" covers whole projects the person or their team is part of; "own" only assigned tasks and managed projects. */
function taskAccess(ctx: Ctx, code: string, project: ProjectRow, assignee_id: string | null): boolean {
  const scope = can(ctx, code) ? ctx.permissions[code] : undefined;
  if (!scope) return false;
  if (scope === "own") return covers(ctx, scope, [assignee_id, project.manager_id]);
  return covers(ctx, scope, code === "tasks.view" ? [...people(project), assignee_id] : [project.manager_id]);
}

function taskOut(ctx: Ctx, t: TaskRow): Task {
  const project = projectOf(t);
  const can_edit = !project.archived_at && taskAccess(ctx, "tasks.edit", project, t.assignee_id);
  const { project_id: _project, assignee_id, ...rest } = t;
  return {
    ...rest, project: { id: project.id, name: project.name, code: project.code }, assignee: employeeRef(assignee_id),
    is_overdue: !!t.due_date && t.due_date < ctx.today && t.status !== "done" && t.status !== "cancelled", can_edit,
    // The person doing the work can always move their own task forward.
    can_move: can_edit || (!project.archived_at && !!ctx.employee && assignee_id === ctx.employee.id && t.status !== "cancelled"),
  };
}

export function visibleTasks(ctx: Ctx, query: Args["query"] = {}): Task[] {
  need(ctx, "tasks.view");
  return db().tasks
    .filter((t) => taskAccess(ctx, "tasks.view", projectOf(t), t.assignee_id) && (!query.project_id || t.project_id === query.project_id) && (query.project_id || !projectOf(t).archived_at)
      && (!query.status || t.status === query.status) && (!query.priority || t.priority === query.priority) && (!query.assignee_id || t.assignee_id === query.assignee_id)
      && (query.mine !== true || (!!ctx.employee && t.assignee_id === ctx.employee.id)) && matches(query.q, t.title, t.code)
      && (!query.date_from || (!!t.due_date && t.due_date >= String(query.date_from))) && (!query.date_to || (!!t.due_date && t.due_date <= String(query.date_to))))
    .map((t) => taskOut(ctx, t))
    .filter((t) => (query.open !== true || (t.status !== "done" && t.status !== "cancelled")) && (query.overdue !== true || t.is_overdue));
}

function getTask(ctx: Ctx, id: unknown): TaskRow {
  need(ctx, "tasks.view");
  const row = find(db().tasks, id, "Task");
  return taskAccess(ctx, "tasks.view", projectOf(row), row.assignee_id) ? row : fail(404, "not_found", "Task was not found.");
}

function assignee(value: unknown, project: ProjectRow): string | null {
  if (!value) return null;
  const employee = activeEmployee(value, "assignee_id");
  if (!people(project).includes(employee.id)) invalid("assignee_id", `${employee.name} isn't a member of this project.`);
  return employee.id;
}

function addTask(ctx: Ctx, project: ProjectRow, body: Args["body"]): TaskRow {
  if (project.archived_at || project.status === "completed" || project.status === "cancelled") conflict("This project is closed.");
  const status = oneOf(TASK_STATUSES, body.status ?? "todo", "status");
  const row: TaskRow = {
    id: newId(), code: `${project.code}-${project.next_task}`, title: text(body, "title", "Title"), description: optional(body.description, "description"), project_id: project.id,
    assignee_id: assignee(body.assignee_id, project), status, priority: oneOf(PRIORITIES, body.priority ?? "medium", "priority"),
    due_date: optionalDate(body.due_date, "due_date", "Due date"), completed_at: status === "done" ? ctx.now : null, created_at: ctx.now,
  };
  project.next_task += 1;
  db().tasks.push(row);
  audit(ctx, "create", "task", row.id, `${row.code} ${row.title}`);
  tellAssignee(ctx, row);
  return row;
}
function tellAssignee(ctx: Ctx, t: TaskRow): void {
  if (!t.assignee_id || t.assignee_id === ctx.employee?.id) return;
  notifyEmployee(t.assignee_id, "task_assigned", `task:${t.id}:${t.assignee_id}`, `New task: ${t.title}`, projectOf(t).name, `/projects/${t.project_id}`);
}

export const tasks = {
  list: ({ ctx, query }: Args) => paginate(visibleTasks(ctx, query), query, "due_date"),
  get: ({ ctx, id }: Args) => taskOut(ctx, getTask(ctx, id)),
  create({ ctx, body }: Args): Task {
    need(ctx, "tasks.create");
    const project = getProject(ctx, body.project_id || invalid("project_id", "Choose a project."));
    if (!taskAccess(ctx, "tasks.create", project, null)) forbidden("You can't add tasks to this project.");
    return taskOut(ctx, addTask(ctx, project, body));
  },
  update({ ctx, id, body }: Args): Task {
    const row = getTask(ctx, id);
    const project = projectOf(row);
    const { can_edit, can_move } = taskOut(ctx, row);
    const onlyStatus = Object.keys(body).every((key) => key === "status");
    if (!can_edit && !(onlyStatus && can_move && body.status !== "cancelled")) forbidden(project.archived_at ? "This project is archived." : undefined);
    if (project.status === "completed" || project.status === "cancelled") conflict("This project is closed. Reopen it to change its tasks.");
    const before = { ...row };
    if ("title" in body) row.title = text(body, "title", "Title");
    if ("description" in body) row.description = optional(body.description, "description");
    if ("priority" in body) row.priority = oneOf(PRIORITIES, body.priority, "priority");
    if ("due_date" in body) row.due_date = optionalDate(body.due_date, "due_date", "Due date");
    if ("assignee_id" in body && body.assignee_id !== row.assignee_id) row.assignee_id = assignee(body.assignee_id, project);
    if ("status" in body && body.status !== row.status) {
      row.status = oneOf(TASK_STATUSES, body.status, "status");
      row.completed_at = row.status === "done" ? ctx.now : null;
      for (const item of db().action_items.filter((a) => a.task_id === row.id)) item.is_done = row.status === "done";
    }
    audit(ctx, "update", "task", row.id, `${row.code} ${row.title}`, { changes: diff(before, row, ["title", "status", "priority", "assignee_id", "due_date"]) });
    if (row.assignee_id !== before.assignee_id) tellAssignee(ctx, row);
    return taskOut(ctx, row);
  },
  remove({ ctx, id }: Args): void {
    need(ctx, "tasks.delete");
    const row = getTask(ctx, id);
    if (!taskAccess(ctx, "tasks.delete", projectOf(row), null)) forbidden();
    if (projectOf(row).archived_at) conflict("This project is archived.");
    if (db().action_items.some((a) => a.task_id === id)) conflict("This task came from a meeting. Cancel it instead.");
    db().links = db().links.filter((l) => !(l.target_type === "task" && l.target_id === id));
    db().tasks = db().tasks.filter((t) => t.id !== id);
    audit(ctx, "delete", "task", id, `${row.code} ${row.title}`);
  },
};

// ── Meetings ───────────────────────────────────────────────────────────────

const attendees = (m: MeetingRow) => [m.organizer_id, ...m.participant_ids];
const canEditMeeting = (ctx: Ctx, m: MeetingRow) => can(ctx, "meetings.edit") && covers(ctx, ctx.permissions["meetings.edit"], [m.organizer_id]);

const actionOut = (a: ActionItemRow): ActionItem => {
  const task = db().tasks.find((t) => t.id === a.task_id);
  return { id: a.id, title: a.title, assignee: employeeRef(a.assignee_id), due_date: a.due_date, is_done: a.is_done, task: task ? { id: task.id, code: task.code, project_id: task.project_id, status: task.status } : null };
};
function meetingOut(ctx: Ctx, m: MeetingRow): Meeting {
  const { organizer_id, participant_ids, project_id, ...rest } = m;
  return {
    ...rest, organizer: employeeRef(organizer_id)!, participants: participant_ids.map((id) => employeeRef(id)!).filter(Boolean), project: nameRef(db().projects, project_id),
    action_items: db().action_items.filter((a) => a.meeting_id === m.id).map(actionOut), can_edit: canEditMeeting(ctx, m),
  };
}

export function visibleMeetings(ctx: Ctx, query: Args["query"] = {}): Meeting[] {
  const scope = need(ctx, "meetings.view");
  return db().meetings
    .filter((m) => covers(ctx, scope, attendees(m)) && matches(query.q, m.title, m.location) && (!query.status || m.status === query.status) && (!query.project_id || m.project_id === query.project_id)
      && (!query.date_from || m.end_at >= String(query.date_from)) && (!query.date_to || m.start_at.slice(0, 10) <= String(query.date_to)))
    .map((m) => meetingOut(ctx, m));
}
function getMeeting(ctx: Ctx, id: unknown): MeetingRow {
  const scope = need(ctx, "meetings.view");
  const row = find(db().meetings, id, "Meeting");
  return covers(ctx, scope, attendees(row)) ? row : fail(404, "not_found", "Meeting was not found.");
}
function editableMeeting(ctx: Ctx, id: unknown): MeetingRow {
  const row = getMeeting(ctx, id);
  return canEditMeeting(ctx, row) ? row : forbidden("Only the organizer can change this meeting.");
}

function meetingUrl(value: unknown): string | null {
  const url = optional(value, "url", 500);
  if (url && !/^https?:\/\/[^\s]+$/i.test(url)) invalid("url", "Enter a link that starts with https://");
  return url;
}

function meetingFields(ctx: Ctx, body: Args["body"], row: MeetingRow): MeetingRow {
  const next = { ...row };
  if ("title" in body || !row.title) next.title = text(body, "title", "Title");
  if ("start_at" in body || !row.start_at) next.start_at = instant(body.start_at, "start_at", "Start");
  if ("end_at" in body || !row.end_at) next.end_at = instant(body.end_at, "end_at", "End");
  if (next.end_at <= next.start_at) invalid("end_at", "The meeting must end after it starts.");
  if (Date.parse(next.end_at) - Date.parse(next.start_at) > 86_400_000) invalid("end_at", "A meeting can last one day at most.");
  if ("participant_ids" in body) {
    const ids = [...new Set(Array.isArray(body.participant_ids) ? body.participant_ids.map(String) : [])].filter((id) => id !== next.organizer_id);
    next.participant_ids = ids.map((id) => (row.participant_ids.includes(id) ? id : activeEmployee(id, "participant_ids").id));
  }
  if ("project_id" in body) next.project_id = body.project_id ? (body.project_id === row.project_id ? row.project_id : getProject(ctx, body.project_id).id) : null;
  for (const field of ["location", "agenda", "minutes", "decisions"] as const) if (field in body) next[field] = optional(body[field], field, field === "location" ? 200 : 20_000);
  if ("url" in body) next.url = meetingUrl(body.url);
  if ("status" in body) next.status = oneOf(MEETING_STATUSES, body.status, "status");
  if (next.status === "completed" && row.status !== "completed" && next.start_at > ctx.now) conflict("This meeting hasn't started yet.");
  return next;
}
function invite(ctx: Ctx, m: MeetingRow, ids: string[]): void {
  for (const id of ids) {
    if (id !== ctx.employee?.id) notifyEmployee(id, "meeting_scheduled", `meeting:${m.id}:${m.start_at}`, m.title, `Organized by ${employeeRef(m.organizer_id)?.name}`, `/meetings/${m.id}`);
  }
}

export const meetings = {
  list: ({ ctx, query }: Args) => paginate(visibleMeetings(ctx, query), query, "-start_at"),
  get: ({ ctx, id }: Args) => meetingOut(ctx, getMeeting(ctx, id)),
  /** Who is already busy. A warning only: the meeting can still be scheduled. */
  conflicts({ ctx, query }: Args): MeetingConflict[] {
    need(ctx, "meetings.create");
    const [start, end] = [instant(query.start_at, "start_at", "Start"), instant(query.end_at, "end_at", "End")];
    const ids = String(query.employee_ids ?? "").split(",").filter(Boolean);
    return db().meetings.filter((m) => m.status === "scheduled" && m.id !== query.exclude_id && m.start_at < end && start < m.end_at)
      .flatMap((m) => attendees(m).filter((id) => ids.includes(id)).map((id) => ({
        employee: employeeRef(id)!, start_at: m.start_at, end_at: m.end_at,
        // The title of a meeting the person can't open stays private.
        meeting_title: covers(ctx, ctx.permissions["meetings.view"], attendees(m)) ? m.title : "Another meeting",
      })));
  },
  create({ ctx, body }: Args): Meeting {
    need(ctx, "meetings.create");
    if (!ctx.employee) forbidden("Your account isn't linked to an employee profile.");
    const row = meetingFields(ctx, { ...body, status: "scheduled" }, {
      id: newId(), title: "", organizer_id: ctx.employee!.id, participant_ids: [], project_id: null, start_at: "", end_at: "", location: null, url: null, agenda: null, minutes: null, decisions: null, status: "scheduled",
    });
    if (row.end_at < ctx.now) invalid("start_at", "Choose a time that hasn't passed.");
    db().meetings.push(row);
    audit(ctx, "create", "meeting", row.id, row.title);
    invite(ctx, row, row.participant_ids);
    return meetingOut(ctx, row);
  },
  update({ ctx, id, body }: Args): Meeting {
    const row = editableMeeting(ctx, id);
    const before = { ...row };
    if (row.status === "cancelled" && body.status !== "scheduled") conflict("This meeting is cancelled.");
    Object.assign(row, meetingFields(ctx, body, row));
    audit(ctx, "update", "meeting", row.id, row.title, { changes: diff(before, row, ["title", "start_at", "end_at", "status", "location", "participant_ids", "project_id"]) });
    if (row.status === "scheduled") invite(ctx, row, row.start_at !== before.start_at ? row.participant_ids : row.participant_ids.filter((p) => !before.participant_ids.includes(p)));
    if (row.status === "cancelled" && before.status !== "cancelled") {
      for (const p of row.participant_ids) notifyEmployee(p, "meeting_scheduled", `meeting:${row.id}:cancelled:${row.start_at}`, `Cancelled: ${row.title}`, "This meeting won't take place.", `/meetings/${row.id}`);
    }
    return meetingOut(ctx, row);
  },
  remove({ ctx, id }: Args): void {
    const scope = need(ctx, "meetings.delete");
    const row = getMeeting(ctx, id);
    if (!covers(ctx, scope, [row.organizer_id])) forbidden("Only the organizer can delete this meeting.");
    if (row.status === "completed") conflict("A completed meeting is part of the record and can't be deleted.");
    if (db().action_items.some((a) => a.meeting_id === id && a.task_id)) conflict("This meeting has tasks. Cancel it instead.");
    db().action_items = db().action_items.filter((a) => a.meeting_id !== id);
    db().links = db().links.filter((l) => !(l.target_type === "meeting" && l.target_id === id));
    db().meetings = db().meetings.filter((m) => m.id !== id);
    audit(ctx, "delete", "meeting", id, row.title);
  },
  addAction({ ctx, id, body }: Args): ActionItem {
    const meeting = editableMeeting(ctx, id);
    if (meeting.status === "cancelled") conflict("This meeting is cancelled.");
    const row: ActionItemRow = {
      id: newId(), meeting_id: id, title: text(body, "title", "Title"), assignee_id: body.assignee_id ? activeEmployee(body.assignee_id, "assignee_id").id : null,
      due_date: optionalDate(body.due_date, "due_date", "Due date"), is_done: false, task_id: null,
    };
    db().action_items.push(row);
    return actionOut(row);
  },
  updateAction({ ctx, id, body }: Args): ActionItem {
    const row = find(db().action_items, id, "Action item");
    const meeting = getMeeting(ctx, row.meeting_id);
    const mine = !!ctx.employee && row.assignee_id === ctx.employee.id;
    const onlyDone = Object.keys(body).every((key) => key === "is_done");
    if (!canEditMeeting(ctx, meeting) && !(mine && onlyDone)) forbidden();
    if (row.task_id) conflict("This item is a task now. Change it there.");
    if ("title" in body) row.title = text(body, "title", "Title");
    if ("assignee_id" in body) row.assignee_id = body.assignee_id ? activeEmployee(body.assignee_id, "assignee_id").id : null;
    if ("due_date" in body) row.due_date = optionalDate(body.due_date, "due_date", "Due date");
    if ("is_done" in body) row.is_done = body.is_done === true;
    return actionOut(row);
  },
  removeAction({ ctx, id }: Args): void {
    const row = find(db().action_items, id, "Action item");
    editableMeeting(ctx, row.meeting_id);
    if (row.task_id) conflict("This item is a task now. Cancel the task instead.");
    db().action_items = db().action_items.filter((a) => a.id !== id);
  },
  /** Asking twice gives the same task back; an item never becomes two tasks. */
  convert({ ctx, id, body }: Args): Task {
    const row = find(db().action_items, id, "Action item");
    const meeting = editableMeeting(ctx, row.meeting_id);
    const existing = db().tasks.find((t) => t.id === row.task_id);
    if (existing) return taskOut(ctx, existing);
    need(ctx, "tasks.create");
    const project = getProject(ctx, meeting.project_id ?? body.project_id ?? invalid("project_id", "Choose a project for this task."));
    if (!taskAccess(ctx, "tasks.create", project, null)) forbidden("You can't add tasks to this project.");
    const task = addTask(ctx, project, {
      title: row.title, assignee_id: "assignee_id" in body ? body.assignee_id : row.assignee_id, due_date: row.due_date, status: row.is_done ? "done" : "todo", description: `From the meeting "${meeting.title}"`,
    });
    row.task_id = task.id;
    return taskOut(ctx, task);
  },
};

export function meetingReminders(ctx: Ctx): void {
  if (!db().settings.modules.meetings || !ctx.employee) return;
  const soon = new Date(Date.parse(ctx.now) + 86_400_000).toISOString();
  for (const m of db().meetings.filter((x) => x.status === "scheduled" && x.start_at > ctx.now && x.start_at <= soon && attendees(x).includes(ctx.employee!.id))) {
    notify(ctx.user.id, "meeting_reminder", `reminder:${m.id}:${m.start_at}`, `Upcoming: ${m.title}`, m.location ?? "Starts within 24 hours", `/meetings/${m.id}`);
  }
}
