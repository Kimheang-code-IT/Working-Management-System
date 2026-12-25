import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AttendanceDay, AttendanceToday, Dashboard, DocumentItem, DocumentLink, DriveItem, EmployeeRequest, FolderItem, LeaveBalance, Meeting, NotificationList, Page, Project, Report, Role,
  Session, Task, UserAccount,
} from "@/lib/api/types";
import type { HttpRequest } from "@/lib/api/http-client";
import { db, resetDb } from "@/lib/mock/db";
import { handle } from "@/lib/mock/server";

/** The business rules of the mock API, called the way the app calls it. The clock is Wednesday 2026-10-07, 10:00 in Phnom Penh. */

const NOW = "2026-10-07T03:00:00.000Z";

const get = <T>(path: string, query?: HttpRequest["query"]) => handle<T>(path, { query });
const send = <T>(method: HttpRequest["method"], path: string, body: unknown = {}) => handle<T>(path, { method, body });
const as = (name: string) => send<Session>("POST", "/auth/login", { email: `${name}@example.com`, password: "password1" });
const status = (code: number) => ({ status: code });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  localStorage.clear();
  resetDb();
});
afterEach(() => vi.useRealTimers());

const upload = (name: string, content: BlobPart, parent_id?: string) => {
  const form = new FormData();
  form.append("file", new File([content], name));
  if (parent_id) form.append("parent_id", parent_id);
  return send<DocumentItem>("POST", "/documents", form);
};

describe("sign-in and access", () => {
  it("needs a session for everything but login and health", async () => {
    await expect(get("/projects")).rejects.toMatchObject(status(401));
    await expect(get("/health")).resolves.toEqual({ status: "ok" });
  });

  it("gives the same answer for an unknown account and a bad password", async () => {
    const wrong = await as("nobody").catch((e: Error) => e.message);
    const short = await send("POST", "/auth/login", { email: "sokha@example.com", password: "x" }).catch((e: Error) => e.message);
    expect(wrong).toBe(short);
  });

  it("limits employees to their own records", async () => {
    await as("bopha");
    expect((await get<Page<unknown>>("/employees")).total).toBe(1);
    await expect(get("/employees/emp-06")).rejects.toMatchObject(status(404));
    await expect(get("/users")).rejects.toMatchObject(status(403));
    await expect(get("/reports/projects")).rejects.toMatchObject(status(403));
    await expect(send("POST", "/projects", { name: "X", code: "X" })).rejects.toMatchObject(status(403));
    const tasks = await get<Page<Task>>("/tasks");
    expect(tasks.items.every((t) => t.assignee?.id === "emp-05")).toBe(true);
  });

  it("limits managers to their team", async () => {
    await as("sreymom");
    const people = await get<Page<{ department: { id: string } }>>("/employees");
    expect(people.total).toBe(6);
    await expect(get("/employees/emp-11")).rejects.toMatchObject(status(404));
  });

  it("protects the last administrator and one's own access", async () => {
    await as("sokha");
    await expect(send("PATCH", "/users/usr-01", { is_active: false })).rejects.toMatchObject(status(403));
    await send("PATCH", "/users/usr-02", { role_ids: ["role-admin"] });
    await as("dara");
    await send("PATCH", "/users/usr-01", { is_active: false });
    await expect(send("PATCH", "/employees/emp-02", { status: "inactive" })).rejects.toMatchObject(status(403));
  });

  it("asks new accounts to choose a password first", async () => {
    await as("sokha");
    const user = await send<UserAccount & { temporary_password: string }>("POST", "/users", { name: "New Person", email: "new@example.com", role_ids: ["role-employee"] });
    expect(user.temporary_password.length).toBeGreaterThanOrEqual(12);
    await as("new");
    await expect(get("/dashboard")).rejects.toMatchObject({ code: "password_change_required" });
    await send("POST", "/auth/password", { current_password: user.temporary_password, new_password: "another-one" });
    await expect(get("/dashboard")).resolves.toBeTruthy();
  });

  it("never lets a role hand out more than its owner has", async () => {
    await as("sokha");
    const role = await send<Role>("POST", "/roles", { name: "Office", permissions: { "users.view": "all", "users.manage": "all" } });
    await send("PATCH", "/users/usr-13", { role_ids: [role.id] });
    await as("theary");
    await expect(send("PATCH", "/users/usr-05", { role_ids: ["role-admin"] })).rejects.toMatchObject(status(403));
    await expect(send("POST", "/users/usr-01/reset-password")).rejects.toMatchObject(status(403));
  });

  it("ends access when someone resigns and keeps their history", async () => {
    await as("sokha");
    await send("PATCH", "/employees/emp-12", { status: "resigned", end_date: "2026-10-07" });
    await expect(as("samnang")).rejects.toMatchObject(status(401));
    await as("sokha");
    await expect(send("DELETE", "/employees/emp-12")).rejects.toMatchObject(status(409));
  });
});

describe("modules", () => {
  it("blocks a module that is off, keeps its data, and checks what depends on it", async () => {
    await as("sokha");
    await expect(send("PATCH", "/settings", { modules: { attendance: false } })).rejects.toMatchObject(status(409));
    await send("PATCH", "/settings", { modules: { projects: false } });
    await expect(get("/projects")).rejects.toMatchObject({ code: "module_disabled" });
    expect((await get<Dashboard>("/dashboard")).projects).toBeNull();
    expect((await get<Session>("/auth/me")).permissions["projects.view"]).toBeUndefined();
    await send("PATCH", "/settings", { modules: { projects: true } });
    expect((await get<Page<Project>>("/projects")).total).toBe(10);
  });
});

describe("projects and tasks", () => {
  it("counts progress from tasks that aren't cancelled", async () => {
    await as("sokha");
    expect(await get<Project>("/projects/prj-bud")).toMatchObject({ tasks_done: 1, tasks_total: 3, progress: 33 });
    expect(await get<Project>("/projects/prj-mob")).toMatchObject({ tasks_total: 0, progress: 0 });
  });

  it("closes a project only when its tasks are finished", async () => {
    await as("vannak");
    await expect(send("PATCH", "/projects/prj-bud", { status: "completed" })).rejects.toMatchObject(status(409));
    await send("PATCH", "/tasks/tsk-bud-2", { status: "done" });
    await send("PATCH", "/tasks/tsk-bud-3", { status: "done" });
    expect(await send<Project>("PATCH", "/projects/prj-bud", { status: "completed" })).toMatchObject({ status: "completed", progress: 100 });
    await expect(send("POST", "/tasks", { project_id: "prj-bud", title: "Late" })).rejects.toMatchObject(status(409));
  });

  it("lets the assignee move a task but not rewrite it", async () => {
    await as("bopha");
    expect(await send<Task>("PATCH", "/tasks/tsk-web-3", { status: "in_review" })).toMatchObject({ status: "in_review" });
    await expect(send("PATCH", "/tasks/tsk-web-3", { title: "Mine" })).rejects.toMatchObject(status(403));
    await expect(send("PATCH", "/tasks/tsk-web-5", { status: "done" })).rejects.toMatchObject(status(404));
  });

  it("tells the assignee once and only accepts project members", async () => {
    await as("sreymom");
    await expect(send("POST", "/tasks", { project_id: "prj-web", title: "T", assignee_id: "emp-11" })).rejects.toMatchObject(status(422));
    await send("POST", "/tasks", { project_id: "prj-web", title: "Write footer text", assignee_id: "emp-07" });
    await as("channary");
    const inbox = await get<NotificationList>("/notifications");
    expect(inbox.items.filter((n) => n.title.includes("Write footer text"))).toHaveLength(1);
  });

  it("undoes everything when a request fails", async () => {
    await as("sreymom");
    const before = JSON.stringify(db().projects);
    await expect(send("PATCH", "/projects/prj-web", { name: "Changed", due_date: "2020-01-01" })).rejects.toMatchObject(status(422));
    expect(JSON.stringify(db().projects)).toBe(before);
  });
});

describe("attendance", () => {
  it("checks in and out once", async () => {
    await as("bopha");
    await expect(send("POST", "/attendance/check-out")).rejects.toMatchObject(status(409));
    const day = await send<AttendanceDay>("POST", "/attendance/check-in");
    expect(day).toMatchObject({ status: "late", late_minutes: 120, check_in_at: NOW });
    await expect(send("POST", "/attendance/check-in")).rejects.toMatchObject(status(409));
    vi.setSystemTime(new Date("2026-10-07T10:00:00Z"));
    // 10:00–17:00 less the 12:00–13:00 break.
    expect(await send<AttendanceDay>("POST", "/attendance/check-out")).toMatchObject({ worked_minutes: 360, early_minutes: 0 });
    await expect(send("POST", "/attendance/check-out")).rejects.toMatchObject(status(409));
    expect(await get<AttendanceToday>("/attendance/today")).toMatchObject({ can_check_in: false, can_check_out: false });
  });

  it("marks nobody absent before work ends", async () => {
    await as("bopha");
    const today = () => get<Page<AttendanceDay>>("/attendance", { date_from: "2026-10-07", date_to: "2026-10-07" }).then((p) => p.items[0].status);
    expect(await today()).toBe("not_checked_in");
    vi.setSystemTime(new Date("2026-10-07T10:00:00Z"));
    expect(await today()).toBe("absent");
  });

  it("shows holidays, days off and missing check-outs", async () => {
    await as("sokha");
    db().attendance = [{ id: "a1", employee_id: "emp-05", date: "2026-10-06", check_in_at: "2026-10-06T00:55:00.000Z", check_out_at: null, note: null }];
    db().holidays.push({ id: "h", date: "2026-10-05", name: "Test holiday" });
    const { items } = await get<Page<AttendanceDay>>("/attendance", { date_from: "2026-10-04", date_to: "2026-10-06", employee_id: "emp-05" });
    expect(items.map((d) => d.status)).toEqual(["missing_checkout", "holiday", "day_off"]);
  });

  it("excuses only the approved interval and keeps the recorded time", async () => {
    await as("sokha");
    db().attendance = [{ id: "a1", employee_id: "emp-05", date: "2026-10-06", check_in_at: "2026-10-06T03:00:00.000Z", check_out_at: "2026-10-06T10:00:00.000Z", note: null }];
    db().requests = [{
      id: "r", kind: "permission", employee_id: "emp-05", leave_type_id: null, permission_type: "late_arrival", start_date: "2026-10-06", end_date: "2026-10-06", day_part: "full", start_time: "08:00",
      end_time: "09:00", days: 0, reason: "x", status: "approved", approver_id: "emp-03", decided_by: "emp-03", decided_at: NOW, decision_note: null, created_at: NOW,
    }];
    const { items } = await get<Page<AttendanceDay>>("/attendance", { date_from: "2026-10-06", date_to: "2026-10-06", employee_id: "emp-05" });
    expect(items[0]).toMatchObject({ status: "late", late_minutes: 60, excused_minutes: 60, check_in_at: "2026-10-06T03:00:00.000Z" });
  });

  it("needs a reason and authority to correct", async () => {
    const row = db().attendance.find((a) => a.employee_id === "emp-05" && a.date === "2026-10-06") ?? { id: "" };
    const times = { check_in_at: "2026-10-06T01:00:00Z", check_out_at: "2026-10-06T10:00:00Z" };
    await as("bopha");
    await expect(send("POST", `/attendance/${row.id}/correct`, { ...times, reason: "Forgot" })).rejects.toMatchObject(status(403));
    await as("sreymom");
    await expect(send("POST", `/attendance/${row.id}/correct`, times)).rejects.toMatchObject({ fields: { reason: expect.anything() } });
    expect(await send<AttendanceDay>("POST", `/attendance/${row.id}/correct`, { ...times, reason: "Forgot" })).toMatchObject({ corrected: true, worked_minutes: 480 });
    expect(await get("/attendance/" + row.id + "/corrections")).toHaveLength(1);
    expect(db().audit[0]).toMatchObject({ action: "correct", reason: "Forgot", actor: "Sreymom Ly" });
  });
});

describe("leave and permission", () => {
  const annual = (q: Page<LeaveBalance>) => q.items.find((b) => b.leave_type.id === "lvt-annual")!;
  const balance = async () => annual(await get<Page<LeaveBalance>>("/leave-balances", { employee_id: "emp-05" }));
  // Friday to Monday: two working days.
  const body = { kind: "leave", leave_type_id: "lvt-annual", start_date: "2026-10-30", end_date: "2026-11-02", reason: "Trip" };

  it("counts working days and moves the balance exactly once", async () => {
    db().requests = [];
    await as("bopha");
    const request = await send<EmployeeRequest>("POST", "/requests", body);
    expect(request).toMatchObject({ days: 2, status: "pending", can_decide: false });
    expect(await balance()).toMatchObject({ used: 0, pending: 2, remaining: 16 });
    await expect(send("POST", "/requests", body)).rejects.toMatchObject({ fields: { start_date: expect.anything() } });
    await expect(send("POST", `/requests/${request.id}/approve`)).rejects.toMatchObject(status(403));

    await as("sreymom");
    await send("POST", `/requests/${request.id}/approve`);
    await expect(send("POST", `/requests/${request.id}/approve`)).rejects.toMatchObject(status(409));
    expect(await balance()).toMatchObject({ used: 2, pending: 0, remaining: 16 });

    await as("bopha");
    await expect(send("POST", `/requests/${request.id}/cancel`, { note: "x" })).rejects.toMatchObject(status(403));
    await as("sreymom");
    await send("POST", `/requests/${request.id}/cancel`, { note: "Plans changed" });
    await expect(send("POST", `/requests/${request.id}/cancel`, { note: "again" })).rejects.toMatchObject(status(409));
    expect(await balance()).toMatchObject({ used: 0, pending: 0, remaining: 18 });
  });

  it("refuses too many days, bad dates and self-approval", async () => {
    db().requests = [];
    await as("sreymom");
    await expect(send("POST", "/requests", { ...body, start_date: "2026-10-12", end_date: "2026-11-20" })).rejects.toMatchObject(status(422));
    await expect(send("POST", "/requests", { ...body, end_date: "2026-10-01" })).rejects.toMatchObject({ fields: { end_date: expect.anything() } });
    const own = await send<EmployeeRequest>("POST", "/requests", body);
    await expect(send("POST", `/requests/${own.id}/approve`)).rejects.toMatchObject(status(403));
    await as("vannak");
    await expect(send("POST", `/requests/${own.id}/approve`)).rejects.toMatchObject(status(404));
  });

  it("blocks check-in on approved full-day leave", async () => {
    db().requests = [];
    await as("bopha");
    const request = await send<EmployeeRequest>("POST", "/requests", { ...body, start_date: "2026-10-07", end_date: "2026-10-07" });
    await as("sreymom");
    await send("POST", `/requests/${request.id}/approve`);
    await as("bopha");
    await expect(send("POST", "/attendance/check-in")).rejects.toMatchObject(status(409));
  });

  it("never lists a cancel or decision the API would refuse", async () => {
    await as("bopha");
    const { items } = await get<Page<EmployeeRequest>>("/requests");
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((r) => !r.can_decide && r.can_cancel === (r.status === "pending"))).toBe(true);
  });
});

describe("documents", () => {
  it("keeps files private until they are shared", async () => {
    await as("bopha");
    const file = await upload("plan.txt", "secret");
    await as("rithy");
    await expect(get(`/documents/${file.id}`)).rejects.toMatchObject(status(404));
    await expect(get(`/documents/${file.id}/content`)).rejects.toMatchObject(status(404));
    await as("bopha");
    await send("PUT", `/documents/${file.id}/grants`, { grants: [{ subject_type: "user", subject_id: "usr-06", access: "view" }] });
    await as("rithy");
    const content = await get<Blob>(`/documents/${file.id}/content`);
    expect(content.size).toBe(6);
    await expect(send("PATCH", `/documents/${file.id}`, { name: "mine.txt" })).rejects.toMatchObject(status(403));
    await expect(send("PUT", `/documents/${file.id}/grants`, { grants: [] })).rejects.toMatchObject(status(403));
    expect((await get<NotificationList>("/notifications")).items.some((n) => n.type === "document_shared")).toBe(true);
  });

  it("checks type, content and name of uploads", async () => {
    await as("bopha");
    await expect(upload("run.exe", "x")).rejects.toMatchObject(status(422));
    await expect(upload("fake.pdf", "not a pdf")).rejects.toMatchObject(status(422));
    await expect(upload("empty.txt", "")).rejects.toMatchObject(status(422));
    expect((await upload("real.pdf", "%PDF-1.4 test")).mime_type).toBe("application/pdf");
    await upload("notes.txt", "a");
    expect((await upload("notes.txt", "b")).name).toBe("notes (2).txt");
  });

  it("passes folder access on and refuses cycles", async () => {
    await as("channary");
    expect((await get<{ path: unknown[] }>("/documents/doc-3")).path).toHaveLength(1);
    await as("sreymom");
    await expect(send("PATCH", "/folders/fld-web", { parent_id: "fld-design" })).rejects.toMatchObject(status(409));
  });

  it("attaching gives no access by itself", async () => {
    await as("bopha");
    await send("POST", "/document-links", { document_id: "doc-11", target_type: "task", target_id: "tsk-web-3" });
    await as("sreymom");
    const query = { target_type: "task", target_id: "tsk-web-3" };
    expect((await get<DocumentLink[]>("/document-links", query))[0].document).toBeNull();
    await as("bopha");
    await expect(send("POST", "/document-links", { document_id: "doc-10", target_type: "task", target_id: "tsk-bud-1" })).rejects.toMatchObject(status(404));
    await send("POST", "/document-links", { document_id: "doc-10", target_type: "task", target_id: "tsk-web-3", give_access: true });
    await as("channary");
    expect((await get<DriveItem>("/documents/doc-10")).access).toBe("view");
  });

  it("trashes, restores and only deletes what isn't attached", async () => {
    await as("sreymom");
    await send("POST", "/documents/doc-3/trash");
    expect((await get<Page<DriveItem>>("/documents", { view: "trash" })).items.map((x) => x.id)).toEqual(["doc-3"]);
    await expect(send("DELETE", "/documents/doc-3")).rejects.toMatchObject(status(409));
    await send("POST", "/documents/doc-3/restore");
    await as("bopha");
    await send("DELETE", "/documents/doc-12");
    await expect(get("/documents/doc-12")).rejects.toMatchObject(status(404));
  });

  it("hides files inside a trashed folder and brings them back with it", async () => {
    await as("sreymom");
    await send("POST", "/folders/fld-web/trash");
    await as("bopha");
    await expect(get("/documents/doc-3")).rejects.toMatchObject(status(404));
    await as("sreymom");
    await send("POST", "/folders/fld-web/restore");
    expect((await get<FolderItem>("/folders/fld-web")).trashed_at).toBeNull();
    await as("bopha");
    await expect(get("/documents/doc-3")).resolves.toBeTruthy();
  });
});

describe("meetings", () => {
  it("turns an action item into one task, however often it is asked", async () => {
    await as("sreymom");
    const first = await send<Task>("POST", "/action-items/act-1/convert-to-task");
    const second = await send<Task>("POST", "/action-items/act-1/convert-to-task");
    expect(second.id).toBe(first.id);
    expect(first).toMatchObject({ project: { id: "prj-inv" }, assignee: { id: "emp-08" } });
    await as("sokha");
    await expect(send("POST", "/action-items/act-4/convert-to-task")).rejects.toMatchObject({ fields: { project_id: expect.anything() } });
  });

  it("warns about busy people without giving away private titles", async () => {
    await as("sokha");
    const meeting = await get<Meeting>("/meetings/mtg-2");
    const query = { start_at: meeting.start_at, end_at: meeting.end_at, employee_ids: "emp-11,emp-05" };
    expect(await get("/meetings/conflicts", query)).toMatchObject([{ employee: { id: "emp-11" }, meeting_title: "Budget review" }]);
    await as("dara");
    expect(await get("/meetings/conflicts", query)).toMatchObject([{ meeting_title: "Another meeting" }]);
  });

  it("is only open to the people in it", async () => {
    await as("bopha");
    await expect(get("/meetings/mtg-2")).rejects.toMatchObject(status(404));
    await expect(send("PATCH", "/meetings/mtg-1", { title: "x" })).rejects.toMatchObject(status(403));
  });
});

describe("dashboard, reports and notifications", () => {
  it("agrees with the lists behind it", async () => {
    await as("sreymom");
    const board = await get<Dashboard>("/dashboard");
    const tasks = await get<Page<Task>>("/tasks", { open: true });
    expect(board.tasks!.open).toBe(tasks.total);
    const report = await get<Report>("/reports/tasks", { status: "done" });
    expect(report.total).toBe((await get<Page<Task>>("/tasks", { status: "done" })).total);
    expect(report.total).toBe(board.tasks!.by_status.done);
  });

  it("exports every matching row, however many a list loads at once", async () => {
    await as("sokha");
    const [task] = db().tasks;
    for (let i = 0; i < 450; i++) db().tasks.push({ ...task, id: `many-${i}`, title: `Many ${i}.` });
    const list = await get<Page<unknown>>("/reports/tasks", { page: "1", page_size: "50" });
    expect(list.items).toHaveLength(50);
    expect(list.total).toBeGreaterThan(450);
    const text = new TextDecoder().decode(await (await get<Blob>("/reports/tasks/export", { format: "xlsx" })).arrayBuffer());
    for (let i = 0; i < 450; i++) expect(text).toContain(`Many ${i}.`);
  });

  it("exports the same rows as a real Excel file, and only with permission", async () => {
    await as("sreymom");
    const file = await get<Blob>("/reports/tasks/export", { format: "xlsx" });
    const bytes = new Uint8Array(await file.arrayBuffer());
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 3, 4]);
    expect(new TextDecoder().decode(bytes)).toContain("Build page templates");
    await as("bopha");
    await expect(get("/reports/tasks/export", { format: "xlsx" })).rejects.toMatchObject(status(403));
  });

  it("reminds once and marks only one's own notifications", async () => {
    db().attendance = [{ id: "a1", employee_id: "emp-05", date: "2026-10-06", check_in_at: "2026-10-06T00:55:00.000Z", check_out_at: null, note: null }];
    await as("bopha");
    await get("/notifications");
    const inbox = await get<NotificationList>("/notifications");
    expect(inbox.items.filter((n) => n.type === "missing_checkout")).toHaveLength(1);
    await expect(send("POST", "/notifications/ntf-1/read")).rejects.toMatchObject(status(404));
    await send("POST", "/notifications/read-all");
    expect((await get<NotificationList>("/notifications")).unread).toBe(0);
  });
});
