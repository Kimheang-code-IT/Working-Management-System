import type { MeetingStatus, Priority, ProjectStatus, TaskStatus } from "@/lib/api/types";
import { addDays, todayIn, zonedIso } from "@/lib/formatters";
import { DB_VERSION, type Db } from "@/lib/mock/db";
import { ADMIN_PERMISSIONS, EMPLOYEE_PERMISSIONS, MANAGER_PERMISSIONS } from "@/lib/mock/permissions";

/** Sample company. Every person is invented; dates are relative to today so the screens always have something current. */

const ZONE = "Asia/Phnom_Penh";
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

/** The nth working day (Mon–Fri) before (negative) or after today. */
function workday(today: string, offset: number): string {
  let date = today;
  const step = offset < 0 ? -1 : 1;
  for (let left = Math.abs(offset); left > 0; ) {
    date = addDays(date, step);
    if (weekday(date) <= 5) left -= 1;
  }
  return date;
}

export function seed(now = new Date()): Db {
  const today = todayIn(ZONE, now);
  const day = (offset: number) => addDays(today, offset);
  const at = (date: string, time: string) => zonedIso(date, time, ZONE);
  const year = Number(today.slice(0, 4));

  const departments = [
    ["dep-ops", "Operations", "Daily operations and field coordination", "emp-02"],
    ["dep-eng", "Engineering", "Software and infrastructure", "emp-03"],
    ["dep-fin", "Finance", "Budgets, purchasing and payments", "emp-04"],
    ["dep-hr", "People & Admin", "Employees, office and policies", "emp-01"],
  ].map(([id, name, description, head_id]) => ({ id, name, description, head_id }));

  const positions = [
    ["pos-dir", "Director"], ["pos-ops-mgr", "Operations Manager"], ["pos-eng-mgr", "Engineering Manager"], ["pos-fin-mgr", "Finance Manager"],
    ["pos-dev", "Software Developer"], ["pos-design", "UI Designer"], ["pos-coord", "Project Coordinator"],
    ["pos-acc", "Accountant"], ["pos-hr", "HR Officer"], ["pos-qa", "QA Engineer"],
  ].map(([id, name]) => ({ id, name, description: null }));

  // number, name, Khmer name, department, position, manager, role, hired, status
  const people: [string, string, string, string, string, string | null, string | null, string, "active" | "inactive" | "resigned"][] = [
    ["01", "Sokha Chan", "ចាន់ សុខា", "dep-hr", "pos-dir", null, "role-admin", "2019-03-01", "active"],
    ["02", "Dara Kim", "គីម ដារ៉ា", "dep-ops", "pos-ops-mgr", "emp-01", "role-manager", "2020-06-15", "active"],
    ["03", "Sreymom Ly", "លី ស្រីមុំ", "dep-eng", "pos-eng-mgr", "emp-01", "role-manager", "2020-09-01", "active"],
    ["04", "Vannak Heng", "ហេង វណ្ណៈ", "dep-fin", "pos-fin-mgr", "emp-01", "role-manager", "2021-01-11", "active"],
    ["05", "Bopha Sok", "សុខ បុប្ផា", "dep-eng", "pos-dev", "emp-03", "role-employee", "2022-02-14", "active"],
    ["06", "Rithy Nou", "នូ រិទ្ធី", "dep-eng", "pos-dev", "emp-03", "role-employee", "2022-08-01", "active"],
    ["07", "Channary Pich", "ពេជ្រ ចាន់ណារី", "dep-eng", "pos-design", "emp-03", "role-employee", "2023-01-09", "active"],
    ["08", "Visal Meas", "មាស វិសាល", "dep-eng", "pos-qa", "emp-03", "role-employee", "2023-05-22", "active"],
    ["09", "Kunthea Ros", "រស់ គន្ធា", "dep-ops", "pos-coord", "emp-02", "role-employee", "2021-11-01", "active"],
    ["10", "Piseth Tan", "តាន់ ពិសិដ្ឋ", "dep-ops", "pos-coord", "emp-02", "role-employee", "2023-10-02", "active"],
    ["11", "Malis Keo", "កែវ ម្លិះ", "dep-fin", "pos-acc", "emp-04", "role-employee", "2022-04-18", "active"],
    ["12", "Samnang Oum", "អ៊ុំ សំណាង", "dep-fin", "pos-acc", "emp-04", "role-employee", "2024-03-04", "active"],
    ["13", "Theary Yim", "យឹម ធារី", "dep-hr", "pos-hr", "emp-01", "role-employee", "2021-07-05", "active"],
    ["14", "Narith Chea", "ជា ណារិទ្ធ", "dep-ops", "pos-coord", "emp-02", null, "2024-06-10", "inactive"],
    ["15", "Sophal Duong", "ដួង សុផល", "dep-eng", "pos-dev", "emp-03", null, "2020-10-12", "resigned"],
  ];
  const emailOf = (name: string) => `${name.split(" ")[0].toLowerCase()}@example.com`;
  const employees = people.map(([n, name, name_local, department_id, position_id, manager_id, role, hire_date, status]) => ({
    id: `emp-${n}`, code: `EMP-0${n}`, name, name_local, email: emailOf(name), phone: `+855 12 000 0${n}`, department_id, position_id, manager_id,
    user_id: role ? `usr-${n}` : null, hire_date, end_date: status === "resigned" ? day(-60) : null, status, notes: null,
  }));
  const users = people.filter((p) => p[6]).map(([n, name, , , , , role]) => ({
    id: `usr-${n}`, name, email: emailOf(name), phone: `+855 12 000 0${n}`, avatar_url: null, is_active: true, must_change_password: false,
    last_login_at: at(workday(today, -1), "08:02"), created_at: at("2025-01-06", "08:00"), role_ids: [role!], preferences: {}, is_system_admin: n === "01",
  }));
  const active = employees.filter((e) => e.status === "active");

  // code, name, manager, members, status, priority, start, due, description
  const projectRows: [string, string, string, string[], ProjectStatus, Priority, number, number, string][] = [
    ["WEB", "Company Website Refresh", "emp-03", ["emp-05", "emp-07", "emp-08"], "active", "high", -40, 12, "New public website with Khmer and English content."],
    ["INV", "Inventory Tracking", "emp-03", ["emp-05", "emp-06", "emp-08"], "active", "urgent", -60, -3, "Track stock across both warehouses."],
    ["OFF", "Office Relocation", "emp-02", ["emp-09", "emp-10", "emp-13"], "active", "medium", -20, 35, "Move the head office to the new building."],
    ["BUD", "Annual Budget Plan", "emp-04", ["emp-11", "emp-12"], "active", "high", -15, 20, "Department budgets for next year."],
    ["TRN", "Staff Training Program", "emp-01", ["emp-13", "emp-09"], "planning", "medium", 7, 60, "Quarterly training calendar for every department."],
    ["MOB", "Field Team Mobile App", "emp-03", ["emp-06", "emp-07"], "planning", "medium", 14, 100, "Daily reports from the field."],
    ["SUP", "Supplier Review", "emp-04", ["emp-11", "emp-10"], "on_hold", "low", -50, 25, "Compare prices and delivery times."],
    ["SEC", "Security Improvements", "emp-03", ["emp-06", "emp-08"], "completed", "high", -120, -30, "Backups, access review and device policy."],
    ["EVT", "Year-End Staff Event", "emp-02", ["emp-09", "emp-13", "emp-10"], "completed", "low", -80, -20, "Venue, food and program."],
    ["CRT", "Paper Forms Cleanup", "emp-02", ["emp-09"], "cancelled", "low", -90, -40, "Replaced by the new request process."],
  ];
  const taskTitles: Record<string, [string, string | null, TaskStatus, Priority, number][]> = {
    WEB: [
      ["Collect page content from departments", "emp-07", "done", "medium", -20], ["Design home page", "emp-07", "done", "high", -12],
      ["Build page templates", "emp-05", "in_progress", "high", 3], ["Translate content to Khmer", "emp-05", "todo", "medium", 6],
      ["Test on phones and tablets", "emp-08", "todo", "medium", 9], ["Review contact form", "emp-08", "in_review", "low", 1],
    ],
    INV: [
      ["Define stock item fields", "emp-05", "done", "high", -40], ["Import current stock list", "emp-06", "done", "high", -25],
      ["Stock movement screen", "emp-05", "in_review", "urgent", -2], ["Low stock warning", "emp-06", "in_progress", "high", -1],
      ["Check counts at warehouse B", "emp-08", "todo", "urgent", 2],
    ],
    OFF: [
      ["Sign lease agreement", "emp-09", "done", "urgent", -8], ["Compare moving companies", "emp-10", "in_progress", "medium", 4],
      ["Plan desk layout", "emp-13", "in_progress", "medium", 7], ["Order network cabling", "emp-10", "todo", "high", 10], ["Inform clients of new address", null, "todo", "low", 28],
    ],
    BUD: [
      ["Collect department requests", "emp-11", "done", "high", -4], ["Prepare draft budget", "emp-12", "in_progress", "high", 5],
      ["Check payroll assumptions", "emp-11", "todo", "medium", 8], ["Old spreadsheet format", "emp-12", "cancelled", "low", -2],
    ],
    TRN: [["List training needs", "emp-13", "todo", "medium", 14], ["Find trainers", "emp-09", "todo", "medium", 21]],
    SUP: [["List current suppliers", "emp-11", "done", "medium", -30], ["Ask for new quotations", "emp-10", "todo", "low", 18]],
    SEC: [["Set up daily backups", "emp-06", "done", "urgent", -70], ["Review account access", "emp-08", "done", "high", -50], ["Write device policy", "emp-06", "done", "medium", -35]],
    EVT: [["Book venue", "emp-09", "done", "high", -45], ["Prepare program", "emp-13", "done", "medium", -25]],
  };
  const projects = projectRows.map(([code, name, manager_id, member_ids, status, priority, start, due, description]) => ({
    id: `prj-${code.toLowerCase()}`, code, name, description, manager_id, member_ids, status, priority, start_date: day(start), due_date: day(due),
    completed_at: status === "completed" ? at(day(due - 1), "16:00") : null, archived_at: null, created_at: at(day(Math.min(start, 0) - 3), "09:00"),
    next_task: (taskTitles[code]?.length ?? 0) + 1,
  }));
  const tasks = projects.flatMap((project) =>
    (taskTitles[project.code] ?? []).map(([title, assignee_id, status, priority, due], index) => ({
      id: `tsk-${project.code.toLowerCase()}-${index + 1}`, code: `${project.code}-${index + 1}`, title, description: null, project_id: project.id,
      assignee_id, status, priority, due_date: day(due), completed_at: status === "done" ? at(day(Math.min(due, -1)), "15:30") : null, created_at: project.created_at,
    })),
  );

  const leave_types = [
    { id: "lvt-annual", name: "Annual leave", is_paid: true, track_balance: true, days_per_year: 18, is_active: true },
    { id: "lvt-sick", name: "Sick leave", is_paid: true, track_balance: true, days_per_year: 10, is_active: true },
    { id: "lvt-special", name: "Special leave", is_paid: true, track_balance: true, days_per_year: 7, is_active: true },
    { id: "lvt-unpaid", name: "Unpaid leave", is_paid: false, track_balance: false, days_per_year: 0, is_active: true },
  ];
  const balances = [year, year + 1].flatMap((y) =>
    active.flatMap((e) =>
      leave_types.filter((t) => t.track_balance).map((t) => ({
        id: `bal-${y}-${e.id}-${t.id}`, employee_id: e.id, leave_type_id: t.id, year: y, entitled: t.days_per_year,
      })),
    ),
  );

  const managerOf = (id: string) => employees.find((e) => e.id === id)?.manager_id ?? null;
  const base = { day_part: "full" as const, start_time: null, end_time: null, permission_type: null, leave_type_id: null, decision_note: null };
  const decided = (employee: string, when: string) => ({ decided_by: managerOf(employee), decided_at: at(when, "10:15") });
  const undecided = { decided_by: null, decided_at: null };
  const leave = (n: number, employee: string, type: string, from: number, to: number, days: number, status: Db["requests"][number]["status"], reason: string) => ({
    ...base, id: `req-${n}`, kind: "leave" as const, employee_id: employee, leave_type_id: type, start_date: workday(today, from), end_date: workday(today, to), days, reason,
    status, approver_id: managerOf(employee), created_at: at(workday(today, Math.min(from, 0) - 3), "09:20"),
    ...(status === "approved" || status === "rejected" ? decided(employee, workday(today, Math.min(from, 0) - 2)) : undecided),
  });
  const permission = (n: number, employee: string, type: "late_arrival" | "early_departure" | "temporary_absence", on: number, start_time: string, end_time: string, status: "pending" | "approved", reason: string) => ({
    ...base, id: `req-${n}`, kind: "permission" as const, employee_id: employee, permission_type: type, start_date: workday(today, on), end_date: workday(today, on), start_time, end_time,
    days: 0, reason, status, approver_id: managerOf(employee), created_at: at(workday(today, Math.min(on, 0) - 1), "14:05"),
    ...(status === "approved" ? decided(employee, workday(today, Math.min(on, 0) - 1)) : undecided),
  });
  const requests: Db["requests"] = [
    leave(1, "emp-06", "lvt-annual", -9, -7, 3, "approved", "Family trip to Kampot"),
    leave(2, "emp-11", "lvt-sick", -5, -5, 1, "approved", "Fever"),
    leave(3, "emp-05", "lvt-annual", 6, 8, 3, "pending", "Visiting parents"),
    leave(4, "emp-09", "lvt-annual", 4, 5, 2, "pending", "Personal matters"),
    leave(5, "emp-12", "lvt-special", 10, 11, 2, "approved", "Sibling's wedding"),
    leave(6, "emp-08", "lvt-annual", 2, 3, 2, "rejected", "Short trip"),
    leave(7, "emp-03", "lvt-annual", 12, 14, 3, "pending", "Holiday"),
    leave(8, "emp-10", "lvt-unpaid", -14, -13, 2, "approved", "Family matters"),
    permission(9, "emp-07", "late_arrival", -3, "08:00", "09:30", "approved", "Doctor appointment"),
    permission(10, "emp-08", "early_departure", 1, "15:30", "17:00", "pending", "School meeting"),
    permission(11, "emp-13", "temporary_absence", -2, "10:00", "11:00", "approved", "Bank errand"),
    permission(12, "emp-10", "late_arrival", 2, "08:00", "09:00", "pending", "Motorbike repair"),
  ];

  const holidays = [year, year + 1].flatMap((y) => [
    { id: `hol-${y}-1`, date: `${y}-01-01`, name: "International New Year" },
    { id: `hol-${y}-2`, date: `${y}-01-07`, name: "Victory over Genocide Day" },
    { id: `hol-${y}-3`, date: `${y}-03-08`, name: "International Women's Day" },
    { id: `hol-${y}-4`, date: `${y}-04-14`, name: "Khmer New Year" },
    { id: `hol-${y}-5`, date: `${y}-04-15`, name: "Khmer New Year" },
    { id: `hol-${y}-6`, date: `${y}-04-16`, name: "Khmer New Year" },
    { id: `hol-${y}-7`, date: `${y}-05-01`, name: "International Labour Day" },
    { id: `hol-${y}-8`, date: `${y}-11-09`, name: "Independence Day" },
  ]);

  // The last 22 working days; today is left open so checking in can be tried.
  const attendance: Db["attendance"] = [];
  for (let back = 22; back >= 1; back--) {
    const date = workday(today, -back);
    if (holidays.some((h) => h.date === date)) continue;
    active.forEach((e, i) => {
      if (requests.some((r) => r.kind === "leave" && r.status === "approved" && r.employee_id === e.id && r.start_date <= date && date <= r.end_date)) return;
      const roll = (i * 7 + back * 5) % 29;
      if (roll === 3) return; // absent
      const minute = (i * 11 + back * 13) % 15;
      const excused = e.id === "emp-07" && back === 3;
      const check_in_at = at(date, excused ? "09:25" : roll % 9 === 0 ? `08:${20 + minute}` : `07:${45 + minute}`);
      const check_out_at = roll === 7 ? null : at(date, roll === 11 ? "15:40" : `17:${String(minute).padStart(2, "0")}`);
      attendance.push({ id: `att-${date}-${e.id}`, employee_id: e.id, date, check_in_at, check_out_at, note: null });
    });
  }

  // Fixed ids, so a phone with its own copy of the sample data accepts the code on another screen.
  const station = (id: string, name: string, is_enabled: boolean): Db["stations"][number] => ({
    id, name, latitude: 11.5564, longitude: 104.9282, radius_m: null, is_enabled, revoked_at: null, created_at: at(workday(today, -22), "08:00"), key_version: 1,
  });
  const stations = [station("sta-main", "Main entrance", true), station("sta-warehouse", "Warehouse", false)];

  const folder = (id: string, name: string, owner_id: string, parent_id: string | null = null, back = 30) => ({
    id, name, parent_id, owner_id, created_at: at(day(-back), "09:00"), updated_at: at(day(-back + 2), "09:00"), trashed_at: null,
  });
  const folders = [
    folder("fld-policies", "Company Policies", "usr-01"), folder("fld-web", "Website Project", "usr-03"), folder("fld-design", "Designs", "usr-03", "fld-web", 25),
    folder("fld-finance", "Finance", "usr-04"), folder("fld-ops", "Office Move", "usr-02"), folder("fld-mine", "My notes", "usr-05"),
  ];
  const SAMPLE = {
    pdf: { mime_type: "application/pdf", size_bytes: 1431, sample: "/demo/sample-invoice.pdf" },
    png: { mime_type: "image/png", size_bytes: 48_200, sample: "/demo/sample-receipt.png" },
  };
  const file = (n: number, name: string, owner_id: string, parent_id: string | null, back: number, trashed = false) => ({
    ...folder(`doc-${n}`, name, owner_id, parent_id, back), ...(name.endsWith(".pdf") ? SAMPLE.pdf : SAMPLE.png), trashed_at: trashed ? at(day(-1), "11:00") : null,
  });
  const documents = [
    file(1, "Employee Handbook.pdf", "usr-01", "fld-policies", 28), file(2, "Leave Policy.pdf", "usr-01", "fld-policies", 27),
    file(3, "Website Proposal.pdf", "usr-03", "fld-web", 24), file(4, "Home Page Draft.png", "usr-07", "fld-design", 14), file(5, "Contact Page Draft.png", "usr-07", "fld-design", 12),
    file(6, "Supplier Quotation.pdf", "usr-04", "fld-finance", 20), file(7, "Paper Purchase Receipt.png", "usr-04", "fld-finance", 9),
    file(8, "Lease Agreement.pdf", "usr-02", "fld-ops", 16), file(9, "Floor Plan.png", "usr-02", "fld-ops", 11),
    file(10, "Stock Count Sheet.pdf", "usr-05", null, 8), file(11, "Meeting Notes.pdf", "usr-05", "fld-mine", 5), file(12, "Old Receipt.png", "usr-05", null, 18, true),
  ];
  const grants: Db["grants"] = [
    { id: "grt-1", item_id: "fld-policies", subject_type: "workspace", subject_id: "workspace", access: "view" },
    { id: "grt-2", item_id: "fld-web", subject_type: "project", subject_id: "prj-web", access: "edit" },
    { id: "grt-3", item_id: "fld-finance", subject_type: "department", subject_id: "dep-fin", access: "view" },
    { id: "grt-4", item_id: "fld-ops", subject_type: "project", subject_id: "prj-off", access: "view" },
    { id: "grt-5", item_id: "doc-10", subject_type: "user", subject_id: "usr-03", access: "view" },
  ];
  const links: Db["links"] = [
    { id: "lnk-1", document_id: "doc-3", target_type: "project", target_id: "prj-web", created_by: "usr-03" },
    { id: "lnk-2", document_id: "doc-4", target_type: "task", target_id: "tsk-web-2", created_by: "usr-07" },
    { id: "lnk-3", document_id: "doc-8", target_type: "project", target_id: "prj-off", created_by: "usr-02" },
    { id: "lnk-4", document_id: "doc-9", target_type: "meeting", target_id: "mtg-3", created_by: "usr-02" },
  ];

  // title, organizer, participants, project, date, start, end, status, location
  const meetingRows: [string, string, string[], string | null, string, string, string, MeetingStatus, string][] = [
    ["Website weekly check-in", "emp-03", ["emp-05", "emp-07", "emp-08"], "prj-web", workday(today, 1), "09:00", "09:45", "scheduled", "Meeting room A"],
    ["Budget review", "emp-04", ["emp-01", "emp-11", "emp-12"], "prj-bud", workday(today, 2), "14:00", "15:00", "scheduled", "Meeting room B"],
    ["Office move planning", "emp-02", ["emp-09", "emp-10", "emp-13"], "prj-off", workday(today, 3), "10:00", "11:00", "scheduled", "Meeting room A"],
    ["Managers' monthly meeting", "emp-01", ["emp-02", "emp-03", "emp-04"], null, workday(today, 5), "08:30", "10:00", "scheduled", "Board room"],
    ["Training needs discussion", "emp-01", ["emp-13", "emp-09"], "prj-trn", workday(today, 7), "13:30", "14:15", "scheduled", "Meeting room B"],
    ["Inventory progress", "emp-03", ["emp-05", "emp-06", "emp-08"], "prj-inv", workday(today, -2), "09:00", "10:00", "completed", "Meeting room A"],
    ["Website design review", "emp-03", ["emp-05", "emp-07"], "prj-web", workday(today, -6), "15:00", "16:00", "completed", "Meeting room B"],
    ["Managers' planning meeting", "emp-01", ["emp-02", "emp-03", "emp-04"], null, workday(today, -10), "08:30", "10:00", "completed", "Board room"],
    ["Supplier call", "emp-04", ["emp-11", "emp-10"], "prj-sup", workday(today, -8), "11:00", "11:30", "cancelled", "Online"],
    ["Security wrap-up", "emp-03", ["emp-06", "emp-08"], "prj-sec", workday(today, -22), "16:00", "16:45", "completed", "Meeting room A"],
  ];
  const meetings = meetingRows.map(([title, organizer_id, participant_ids, project_id, date, from, to, status, location], index) => ({
    id: `mtg-${index + 1}`, title, organizer_id, participant_ids, project_id, start_at: at(date, from), end_at: at(date, to), location, url: null, status,
    agenda: "1. Progress since last time\n2. Open problems\n3. Next steps",
    minutes: status === "completed" ? "Everyone shared progress. Open problems were discussed and given to an owner." : null,
    decisions: status === "completed" ? "Continue with the current plan and review again at the next meeting." : null,
  }));
  const action_items: Db["action_items"] = [
    { id: "act-1", meeting_id: "mtg-6", title: "Count stock again at warehouse B", assignee_id: "emp-08", due_date: day(3), is_done: false, task_id: null },
    { id: "act-2", meeting_id: "mtg-6", title: "Fix the low stock warning", assignee_id: "emp-06", due_date: day(-1), is_done: false, task_id: "tsk-inv-4" },
    { id: "act-3", meeting_id: "mtg-7", title: "Send final logo files", assignee_id: "emp-07", due_date: day(-3), is_done: true, task_id: null },
    { id: "act-4", meeting_id: "mtg-8", title: "Prepare department goals", assignee_id: "emp-02", due_date: day(5), is_done: false, task_id: null },
  ];

  const note = (n: number, user_id: string, type: Db["notifications"][number]["type"], title: string, message: string, link: string, back: number, read = false) => {
    const created_at = at(workday(today, -back), "09:30");
    return { id: `ntf-${n}`, user_id, type, title, message, link, created_at, read_at: read ? created_at : null, key: `seed:${n}` };
  };
  const notifications = [
    note(1, "usr-03", "request_submitted", "Leave request from Bopha Sok", "Annual leave, 3 days", "/requests", 1),
    note(2, "usr-02", "request_submitted", "Leave request from Kunthea Ros", "Annual leave, 2 days", "/requests", 1),
    note(3, "usr-01", "request_submitted", "Leave request from Sreymom Ly", "Annual leave, 3 days", "/requests", 1),
    note(4, "usr-05", "task_assigned", "New task: Build page templates", "Company Website Refresh", "/projects/prj-web", 2),
    note(5, "usr-05", "meeting_scheduled", "Website weekly check-in", "Organized by Sreymom Ly", "/meetings/mtg-1", 1),
    note(6, "usr-08", "request_decided", "Leave request rejected", "Annual leave, 2 days", "/requests", 2),
    note(7, "usr-03", "document_shared", "Bopha Sok shared a file", "Stock Count Sheet.pdf", "/documents/doc-10", 3, true),
    note(8, "usr-06", "request_decided", "Leave request approved", "Annual leave, 3 days", "/requests", 9, true),
  ];

  const log = (n: number, actor: string, action: string, entity_type: string, entity_id: string, entity_label: string, back: number) => ({
    id: `aud-${n}`, actor, action, entity_type, entity_id, entity_label, changes: null, reason: null, created_at: at(workday(today, -back), "10:30"),
  });
  const audit = [
    log(1, "Sreymom Ly", "create", "meeting", "mtg-1", "Website weekly check-in", 1), log(2, "Bopha Sok", "create", "request", "req-3", "Bopha Sok: Annual leave", 3),
    log(3, "Sreymom Ly", "reject", "request", "req-6", "Visal Meas: Annual leave", 2), log(4, "Vannak Heng", "approve", "request", "req-5", "Samnang Oum: Special leave", 2),
    log(5, "Dara Kim", "complete", "project", "prj-evt", "Year-End Staff Event", 15), log(6, "Sokha Chan", "update", "settings", "settings", "Work schedule", 18),
    log(7, "Sreymom Ly", "complete", "project", "prj-sec", "Security Improvements", 21), log(8, "Sokha Chan", "create", "employee", "emp-12", "Samnang Oum", 22),
  ];

  const backup = (n: number, type: "manual" | "automatic", kind: "full" | "database", back: number, status: "completed" | "failed"): Db["system"]["backups"][number] => {
    const made = at(day(-back), "01:00");
    const good = status === "completed";
    return {
      id: `bak-${n}`, name: `wms-${kind}-${day(-back).replaceAll("-", "")}-010000-000${n}`, type, kind, status, size_bytes: good ? (kind === "full" ? 84_000_000 : 6_200_000) - n * 310_000 : null,
      created_at: made, finished_at: made, created_by: type === "manual" ? "Sokha Chan" : "Schedule", error: good ? null : "There isn't enough free space for a backup.", offsite: null,
      checked_at: good ? made : null, info: good ? { records: 1200 - n * 20, files: kind === "full" ? documents.length : 0, files_bytes: kind === "full" ? 71_000_000 : 0, postgres: 18, revision: "0002", problem_count: 0, problems: [], incompatible: null } : {},
    };
  };
  const system: Db["system"] = {
    backups: [backup(1, "automatic", "full", 1, "completed"), backup(2, "automatic", "full", 2, "completed"), backup(3, "automatic", "full", 3, "failed"), backup(4, "manual", "database", 6, "completed")],
    jobs: [],
    schedule: { enabled: true, frequency: "daily", weekday: 1, day: 1, time: "01:00", timezone: ZONE, retention_days: 30, include_documents: true, offsite: false },
    deliveries: [
      { id: "tg-1", event: "backup.succeeded", destination: "Management", status: "sent", attempts: 1, error: null, created_at: at(day(-1), "01:01"), sent_at: at(day(-1), "01:01") },
      { id: "tg-2", event: "backup.failed", destination: "Management", status: "failed", attempts: 6, error: "Telegram can't be reached.", created_at: at(day(-3), "01:01"), sent_at: null },
    ],
    telegram: {
      enabled: true, bot_username: "sample_wms_bot", language: "en", last_test_at: at(day(-6), "09:12"), rules: {}, templates: {}, linked: [],
      destinations: [{ id: "dst-1", name: "Management", chat_id: "-1000000000001", topic_id: null, is_default: true }, { id: "dst-2", name: "HR", chat_id: "-1000000000002", topic_id: 4, is_default: false }],
    },
  };

  return {
    version: DB_VERSION, current_user_id: null, session_started_at: null,
    settings: {
      name: "Mekong Works", logo_url: null, timezone: ZONE, locale: "en",
      modules: { projects: true, attendance: true, requests: true, documents: true, meetings: true, reports: true },
      notifications: {
        task_assigned: true, request_submitted: true, request_decided: true, document_shared: true, meeting_scheduled: true, meeting_reminder: true, missing_checkout: true,
      },
      attendance: {
        qr_enabled: true, qr_required: false, qr_mode: "dynamic", qr_interval_seconds: 30, gps_required: false, multiple_locations: false,
        latitude: 11.5564, longitude: 104.9282, radius_m: 150, allow_corrections: true,
      },
    },
    roles: [
      { id: "role-admin", key: "admin", name: "Admin", description: "Full access to the workspace", permissions: { ...ADMIN_PERMISSIONS } },
      { id: "role-manager", key: "manager", name: "Manager", description: "Manages their own team and projects", permissions: { ...MANAGER_PERMISSIONS } },
      { id: "role-employee", key: "employee", name: "Employee", description: "Own records and assigned work", permissions: { ...EMPLOYEE_PERMISSIONS } },
    ],
    users, departments, positions, employees,
    schedules: [{ id: "sch-1", effective_from: "2019-01-01", start_time: "08:00", end_time: "17:00", break_start: "12:00", break_end: "13:00", work_days: [1, 2, 3, 4, 5], grace_minutes: 10 }],
    holidays, leave_types, balances, projects, tasks, attendance, corrections: [], stations, scans: [], requests, folders, documents, grants, links, meetings, action_items, notifications, audit, system,
  };
}
