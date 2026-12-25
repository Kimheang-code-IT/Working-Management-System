import type { ModuleKey, Scope } from "@/lib/api/types";

/** The permission catalogue and default roles. Same content as backend/app/core/permissions.py. */

/** code: [description, can it be limited to own/team records] */
export const CATALOGUE: Record<string, [string, boolean]> = {
  "employees.view": ["See employee profiles", true],
  "employees.create": ["Add employees", false],
  "employees.edit": ["Edit employee profiles and status", true],
  "employees.delete": ["Delete employees without history", false],
  "employees.manage": ["Manage departments and positions", false],
  "projects.view": ["See projects", true],
  "projects.create": ["Create projects", false],
  "projects.edit": ["Edit, close and archive projects", true],
  "projects.delete": ["Delete projects without tasks", false],
  "tasks.view": ["See tasks", true],
  "tasks.create": ["Create tasks", true],
  "tasks.edit": ["Edit and assign tasks", true],
  "tasks.delete": ["Delete tasks", true],
  "attendance.view": ["See attendance", true],
  "attendance.create": ["Check in and out", false],
  "attendance.edit": ["Correct attendance", true],
  "attendance.manage": ["Manage QR stations", false],
  "requests.view": ["See leave and permission requests", true],
  "requests.create": ["Submit requests", false],
  "requests.approve": ["Approve, reject and cancel requests", true],
  "requests.manage": ["Adjust leave balances", false],
  "documents.view": ["Use documents", false],
  "documents.create": ["Upload files and create folders", false],
  "documents.share": ["Share documents", false],
  "documents.delete": ["Delete documents forever", false],
  "documents.manage": ["Access every document in the workspace", false],
  "meetings.view": ["See meetings", true],
  "meetings.create": ["Schedule meetings", false],
  "meetings.edit": ["Edit meetings and record minutes", true],
  "meetings.delete": ["Delete meetings", true],
  "reports.view": ["See reports", false],
  "reports.export": ["Export reports", false],
  "users.view": ["See user accounts", false],
  "users.manage": ["Create accounts and change access", false],
  "roles.view": ["See roles", false],
  "roles.manage": ["Manage roles and permissions", false],
  "settings.view": ["See workspace settings", false],
  "settings.manage": ["Change workspace settings", false],
  "audit.view": ["See the audit history", false],
  "telegram.manage": ["Set up Telegram and its destinations", false],
  "telegram.events": ["Choose Telegram events and texts", false],
  "telegram.logs": ["See Telegram deliveries", false],
  "telegram.retry": ["Send failed Telegram messages again", false],
  "backups.view": ["See backups (system administrators only)", false],
  "backups.create": ["Make backups (system administrators only)", false],
  "backups.download": ["Download backups (system administrators only)", false],
  "backups.delete": ["Delete backups (system administrators only)", false],
  "backups.restore": ["Restore the system (system administrators only)", false],
  "backups.manage": ["Change backup settings (system administrators only)", false],
};

export const RANK: Record<Scope, number> = { own: 0, team: 1, all: 2 };

/** Which optional module a permission belongs to. Others are always available. */
export const MODULE_OF: Record<string, ModuleKey | undefined> = {
  projects: "projects",
  tasks: "projects",
  attendance: "attendance",
  requests: "requests",
  documents: "documents",
  meetings: "meetings",
  reports: "reports",
};

export const ADMIN_PERMISSIONS = Object.fromEntries(Object.keys(CATALOGUE).map((code) => [code, "all"])) as Record<string, Scope>;

const SHARED: Record<string, Scope> = {
  "attendance.create": "all",
  "requests.create": "all",
  "documents.view": "all",
  "documents.create": "all",
  "documents.share": "all",
  "documents.delete": "all",
};

export const MANAGER_PERMISSIONS: Record<string, Scope> = {
  ...SHARED,
  "employees.view": "team",
  "projects.view": "team",
  "projects.create": "all",
  "projects.edit": "team",
  "tasks.view": "team",
  "tasks.create": "team",
  "tasks.edit": "team",
  "tasks.delete": "team",
  "attendance.view": "team",
  "attendance.edit": "team",
  "requests.view": "team",
  "requests.approve": "team",
  "meetings.view": "team",
  "meetings.create": "all",
  "meetings.edit": "own",
  "meetings.delete": "own",
  "reports.view": "all",
  "reports.export": "all",
};

export const EMPLOYEE_PERMISSIONS: Record<string, Scope> = {
  ...SHARED,
  "employees.view": "own",
  "projects.view": "own",
  "tasks.view": "own",
  "attendance.view": "own",
  "requests.view": "own",
  "meetings.view": "own",
};
