import type {
  AttendanceAction, AttendanceSettings, GrantSubject, Holiday, LeaveType, LinkTarget, MeetingStatus, ModuleKey, NotificationType, PermissionType, Priority,
  Backup, BackupJob, BackupSchedule, ProjectStatus, RequestKind, RequestStatus, Role, TaskStatus, WorkSchedule, EmployeeStatus, AuditEntry, TelegramDelivery, TelegramDestination,
} from "@/lib/api/types";
import { seed } from "@/lib/mock/seed";

/** The mock's tables. Rows hold ids only, like the real database; lib/mock/server.ts turns them into API answers. */

export type UserRow = {
  id: string; name: string; email: string; phone: string | null; avatar_url: string | null; is_active: boolean
  must_change_password: boolean; last_login_at: string | null; created_at: string; role_ids: string[]; preferences: unknown
  /** May back up and restore the server; granted there, not in the app. */
  is_system_admin?: boolean
};
export type EmployeeRow = {
  id: string; code: string; name: string; name_local: string | null; email: string | null; phone: string | null
  department_id: string | null; position_id: string | null; manager_id: string | null; user_id: string | null
  hire_date: string; end_date: string | null; status: EmployeeStatus; notes: string | null
};
export type DepartmentRow = { id: string; name: string; description: string | null; head_id: string | null };
export type PositionRow = { id: string; name: string; description: string | null };
export type ProjectRow = {
  id: string; code: string; name: string; description: string | null; manager_id: string; member_ids: string[]
  status: ProjectStatus; priority: Priority; start_date: string | null; due_date: string | null
  completed_at: string | null; archived_at: string | null; created_at: string; next_task: number
};
export type TaskRow = {
  id: string; code: string; title: string; description: string | null; project_id: string; assignee_id: string | null
  status: TaskStatus; priority: Priority; due_date: string | null; completed_at: string | null; created_at: string
};
export type AttendanceRow = {
  id: string; employee_id: string; date: string; check_in_at: string; check_out_at: string | null; note: string | null
  check_in_station_id?: string | null; check_out_station_id?: string | null
};
export type StationRow = {
  id: string; name: string; latitude: number | null; longitude: number | null; radius_m: number | null; is_enabled: boolean
  revoked_at: string | null; created_at: string
  /** Raising it makes every earlier code and screen link invalid. */
  key_version: number
};
/** Every scan, also refused ones. Keeps the distance to the office, not where the person was. */
export type ScanRow = {
  id: string; employee_id: string; station_id: string | null; request_id: string; action: AttendanceAction
  /** "accepted" or the error code. */
  result: string; distance_m: number | null; accuracy_m: number | null; created_at: string
};
export type CorrectionRow = {
  id: string; attendance_id: string; old_check_in_at: string | null; old_check_out_at: string | null
  new_check_in_at: string; new_check_out_at: string | null; reason: string; corrected_by: string; created_at: string
};
export type BalanceRow = { id: string; employee_id: string; leave_type_id: string; year: number; entitled: number };
export type RequestRow = {
  id: string; kind: RequestKind; employee_id: string; leave_type_id: string | null; permission_type: PermissionType | null
  start_date: string; end_date: string; day_part: "full" | "morning" | "afternoon"; start_time: string | null; end_time: string | null
  /** Working days counted when it was submitted; later schedule changes don't alter it. */
  days: number; reason: string; status: RequestStatus; approver_id: string | null; decided_by: string | null
  decided_at: string | null; decision_note: string | null; created_at: string
};
export type FolderRow = {
  id: string; name: string; parent_id: string | null; owner_id: string; created_at: string; updated_at: string; trashed_at: string | null
};
export type DocumentRow = FolderRow & {
  mime_type: string; size_bytes: number
  /** Address of a bundled sample file. Uploaded files live in lib/mock/files.ts. */
  sample: string | null
};
export type GrantRow = { id: string; item_id: string; subject_type: GrantSubject; subject_id: string; access: "view" | "edit" };
export type LinkRow = { id: string; document_id: string; target_type: LinkTarget; target_id: string; created_by: string };
export type MeetingRow = {
  id: string; title: string; organizer_id: string; participant_ids: string[]; project_id: string | null; start_at: string; end_at: string
  location: string | null; url: string | null; agenda: string | null; minutes: string | null; decisions: string | null; status: MeetingStatus
};
export type ActionItemRow = {
  id: string; meeting_id: string; title: string; assignee_id: string | null; due_date: string | null; is_done: boolean; task_id: string | null
};
export type NotificationRow = {
  id: string; user_id: string; type: NotificationType; title: string; message: string; link: string | null
  read_at: string | null; created_at: string
  /** One event notifies a person once. */
  key: string
};
export type AuditRow = AuditEntry & { entity_id: string };
export type RoleRow = Omit<Role, "user_count">;
export type SettingsRow = {
  name: string; logo_url: string | null; timezone: string; locale: "en" | "km"
  modules: Record<ModuleKey, boolean>; notifications: Record<NotificationType, boolean>; attendance: AttendanceSettings
};

export type SystemRow = {
  backups: Backup[]; jobs: BackupJob[]; schedule: Omit<BackupSchedule, "next_run_at">; deliveries: TelegramDelivery[]
  telegram: {
    enabled: boolean; bot_username: string | null; language: "en" | "km" | "both"; last_test_at: string | null; destinations: TelegramDestination[]
    rules: Record<string, { enabled: boolean; destination_id: string | null }>; templates: Record<string, { en: string; km: string }>
    /** User ids */
    linked: string[]
  }
};

export type Db = {
  version: number
  /** Who is signed in to this browser. */
  current_user_id: string | null
  session_started_at: string | null
  settings: SettingsRow
  roles: RoleRow[]; users: UserRow[]; departments: DepartmentRow[]; positions: PositionRow[]; employees: EmployeeRow[]
  schedules: WorkSchedule[]; holidays: Holiday[]; leave_types: LeaveType[]; balances: BalanceRow[]
  projects: ProjectRow[]; tasks: TaskRow[]; attendance: AttendanceRow[]; corrections: CorrectionRow[]; stations: StationRow[]; scans: ScanRow[]; requests: RequestRow[]
  folders: FolderRow[]; documents: DocumentRow[]; grants: GrantRow[]; links: LinkRow[]
  meetings: MeetingRow[]; action_items: ActionItemRow[]; notifications: NotificationRow[]; audit: AuditRow[]
  system: SystemRow
};

/** Raise when the shape changes: browsers with older sample data start again from the seed. */
export const DB_VERSION = 3;
const KEY = "wms_mock_db";

let current: Db | null = null;

// Another tab changed the data, for example Settings beside an open QR screen: read it again.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === KEY) current = null;
  });
}

export function db(): Db {
  if (current) return current;
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "null") as Db | null;
    if (stored?.version === DB_VERSION) return (current = stored);
  } catch {
    // Unreadable storage: start from the seed.
  }
  return (current = seed());
}

export function saveDb(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Storage full or blocked: the data lasts until the page is reloaded.
  }
}

/** Undo everything a failed request changed, like a database transaction. */
export function transaction<T>(work: () => T): T {
  const before = JSON.stringify(db());
  try {
    const result = work();
    saveDb();
    return result;
  } catch (error) {
    current = JSON.parse(before) as Db;
    throw error;
  }
}

/** Back to the sample data. Used by tests and Settings. */
export function resetDb(): void {
  current = seed();
  saveDb();
}

export const newId = (): string =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
