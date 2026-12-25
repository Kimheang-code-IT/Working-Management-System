/** Request and response shapes of the REST API (/api/v1). The mock and the real API both answer with these. */

export type Id = string
/** "2026-01-31" */
export type IsoDate = string
/** UTC, "2026-01-31T01:00:00.000Z" */
export type IsoDateTime = string

export type Scope = "own" | "team" | "all"
export type ModuleKey = "projects" | "attendance" | "requests" | "documents" | "meetings" | "reports"
export type NotificationType =
  | "task_assigned" | "request_submitted" | "request_decided" | "document_shared"
  | "meeting_scheduled" | "meeting_reminder" | "missing_checkout"

export type Ref = { id: Id; name: string }
export type Page<T> = { items: T[]; total: number; page: number; page_size: number }

export type Session = {
  user: { id: Id; name: string; email: string; phone: string | null; avatar_url: string | null; must_change_password: boolean; created_at: IsoDateTime }
  workspace: { id: Id; name: string; logo_url: string | null; timezone: string; locale: "en" | "km"; modules: Record<ModuleKey, boolean> }
  roles: string[]
  permissions: Record<string, Scope>
  employee: { id: Id; name: string; code: string } | null
}
export type AccountSession = { id: Id; device: string; created_at: IsoDateTime; last_seen_at: IsoDateTime; current: boolean }
export type Workspace = { id: Id; name: string; logo_url: string | null; roles: string[]; current: boolean }

export type EmployeeStatus = "active" | "inactive" | "resigned"
export type Employee = {
  id: Id; code: string; name: string; name_local: string | null; email: string | null; phone: string | null
  department: Ref | null; position: Ref | null; manager: Ref | null
  user: { id: Id; email: string; is_active: boolean } | null
  hire_date: IsoDate; end_date: IsoDate | null; status: EmployeeStatus; notes: string | null
}
/** What any signed-in person may see, for pickers. */
export type DirectoryEntry = { id: Id; name: string; position: string | null; department: string | null; user_id: Id | null }
export type Department = { id: Id; name: string; description: string | null; head: Ref | null; employee_count: number }
export type Position = { id: Id; name: string; description: string | null; employee_count: number }

export type ProjectStatus = "planning" | "active" | "on_hold" | "completed" | "cancelled"
export type TaskStatus = "todo" | "in_progress" | "in_review" | "done" | "cancelled"
export type Priority = "low" | "medium" | "high" | "urgent"
export type Project = {
  id: Id; code: string; name: string; description: string | null; manager: Ref; members: Ref[]
  status: ProjectStatus; priority: Priority; start_date: IsoDate | null; due_date: IsoDate | null
  completed_at: IsoDateTime | null; archived_at: IsoDateTime | null
  progress: number; tasks_done: number; tasks_total: number; is_overdue: boolean; can_edit: boolean
}
export type Task = {
  id: Id; code: string; title: string; description: string | null; project: Ref & { code: string }
  assignee: Ref | null; status: TaskStatus; priority: Priority; due_date: IsoDate | null
  completed_at: IsoDateTime | null; created_at: IsoDateTime; is_overdue: boolean; can_edit: boolean; can_move: boolean
}

export type DayStatus =
  | "present" | "working" | "late" | "early_departure" | "missing_checkout" | "absent"
  | "not_checked_in" | "on_leave" | "holiday" | "day_off"
export type AttendanceDay = {
  /** Null when nobody checked in that day. */
  id: Id | null
  employee: Ref & { code: string }; date: IsoDate; status: DayStatus
  check_in_at: IsoDateTime | null; check_out_at: IsoDateTime | null
  worked_minutes: number; late_minutes: number; early_minutes: number; excused_minutes: number
  /** Names of the QR stations that were scanned; null when a button or a correction set the time. */
  check_in_station: string | null; check_out_station: string | null
  note: string | null; corrected: boolean; can_correct: boolean
}
export type AttendanceAction = "check_in" | "check_out"
export type AttendanceToday = {
  day: AttendanceDay | null; reason: string | null
  /** What the next scan does; null when nothing is left to do today. */
  next_action: AttendanceAction | null
  /** Whether the buttons work, so false while a QR scan is required. */
  can_check_in: boolean; can_check_out: boolean
  qr: { enabled: boolean; required: boolean; gps_required: boolean }
  schedule: { start_time: string; end_time: string } | null
}
export type AttendanceSummary = {
  expected: number; present: number; late: number; on_leave: number; absent: number
  /** Whether this person may correct or add days at all. */
  can_record: boolean
}
export type ScanResult = { action: AttendanceAction; station: string; day: AttendanceDay }
export type AttendanceStation = {
  id: Id; name: string; status: "enabled" | "disabled" | "revoked"
  latitude: number | null; longitude: number | null; radius_m: number | null
  last_scan_at: IsoDateTime | null; created_at: IsoDateTime
}
export type StationDisplay = {
  workspace: string; station: string; mode: "static" | "dynamic"; code: string
  expires_at: IsoDateTime | null; refresh_seconds: number | null
}
export type AttendanceCorrection = {
  id: Id; old_check_in_at: IsoDateTime | null; old_check_out_at: IsoDateTime | null
  new_check_in_at: IsoDateTime; new_check_out_at: IsoDateTime | null; reason: string; corrected_by: string; created_at: IsoDateTime
}

export type LeaveType = { id: Id; name: string; is_paid: boolean; track_balance: boolean; days_per_year: number; is_active: boolean }
export type LeaveBalance = {
  id: Id; employee: Ref; leave_type: Ref; year: number; entitled: number; used: number; pending: number; remaining: number
}
export type RequestKind = "leave" | "permission"
export type RequestStatus = "pending" | "approved" | "rejected" | "cancelled"
export type PermissionType = "late_arrival" | "early_departure" | "temporary_absence"
export type EmployeeRequest = {
  id: Id; kind: RequestKind; employee: Ref; leave_type: Ref | null; permission_type: PermissionType | null
  start_date: IsoDate; end_date: IsoDate; day_part: "full" | "morning" | "afternoon"
  start_time: string | null; end_time: string | null; days: number; reason: string; status: RequestStatus
  approver: Ref | null; decided_by: string | null; decided_at: IsoDateTime | null; decision_note: string | null
  created_at: IsoDateTime; can_decide: boolean; can_cancel: boolean
}

export type Access = "owner" | "edit" | "view"
export type FolderItem = {
  kind: "folder"; id: Id; name: string; parent_id: Id | null; owner: Ref; access: Access; shared: boolean
  created_at: IsoDateTime; updated_at: IsoDateTime; trashed_at: IsoDateTime | null
}
export type DocumentItem = {
  kind: "file"; id: Id; name: string; parent_id: Id | null; owner: Ref; access: Access; shared: boolean
  mime_type: string; size_bytes: number; created_at: IsoDateTime; updated_at: IsoDateTime; trashed_at: IsoDateTime | null
}
export type DriveItem = FolderItem | DocumentItem
export type FileType = "folder" | "pdf" | "image" | "spreadsheet" | "text" | "other"
export type GrantSubject = "user" | "department" | "project" | "workspace"
export type Grant = { id: Id; subject_type: GrantSubject; subject: Ref; access: "view" | "edit" }
export type LinkTarget = "project" | "task" | "meeting" | "request"
/** An attached document. Without access only the fact that something is attached is shown. */
export type DocumentLink = { id: Id; document: DocumentItem | null; can_remove: boolean }
export type DocumentUsage = { id: Id; target_type: LinkTarget; target_id: Id; label: string }

export type MeetingStatus = "scheduled" | "completed" | "cancelled"
export type ActionItem = {
  id: Id; title: string; assignee: Ref | null; due_date: IsoDate | null; is_done: boolean
  task: { id: Id; code: string; project_id: Id; status: TaskStatus } | null
}
export type Meeting = {
  id: Id; title: string; organizer: Ref; participants: Ref[]; project: Ref | null
  start_at: IsoDateTime; end_at: IsoDateTime; location: string | null; url: string | null
  agenda: string | null; minutes: string | null; decisions: string | null; status: MeetingStatus
  action_items: ActionItem[]; can_edit: boolean
}
export type MeetingConflict = { employee: Ref; meeting_title: string; start_at: IsoDateTime; end_at: IsoDateTime }

export type Dashboard = {
  projects: { active: number; overdue: number; items: Project[] } | null
  tasks: { open: number; overdue: number; due_soon: Task[]; by_status: Record<TaskStatus, number> } | null
  attendance: { expected: number; present: number; late: number; on_leave: number; absent: number; week: { date: IsoDate; present: number; late: number; absent: number }[] } | null
  requests: { pending: number; items: EmployeeRequest[] } | null
  meetings: { today: number; items: Meeting[] } | null
  activity: Activity[]
}
export type Activity = { id: Id; actor: string; action: string; entity_type: string; label: string; created_at: IsoDateTime }

export type ReportType = "projects" | "tasks" | "employees" | "attendance" | "requests" | "documents" | "meetings"
export type ReportColumn = { key: string; label: string; type: "text" | "number" | "date" | "datetime" | "status" | "percent" }
export type Report = Page<Record<string, string | number | null>> & {
  title: string; columns: ReportColumn[]; summary: { label: string; value: string | number }[]
}

export type Notification = { id: Id; type: NotificationType; title: string; message: string; link: string | null; read_at: IsoDateTime | null; created_at: IsoDateTime }
export type NotificationList = Page<Notification> & { unread: number }

export type Role = { id: Id; key: "admin" | "manager" | "employee" | null; name: string; description: string | null; permissions: Record<string, Scope>; user_count: number }
export type PermissionInfo = { code: string; module: string; description: string; scoped: boolean }
export type UserAccount = {
  id: Id; name: string; email: string; is_active: boolean; must_change_password: boolean
  last_login_at: IsoDateTime | null; roles: Ref[]; employee: Ref | null
}
export type CreatedUser = UserAccount & { temporary_password: string }

export type WorkspaceSettings = {
  name: string; logo_url: string | null; timezone: string; locale: "en" | "km"
  modules: Record<ModuleKey, boolean>; notifications: Record<NotificationType, boolean>; attendance: AttendanceSettings
}
export type AttendanceSettings = {
  qr_enabled: boolean; qr_required: boolean; qr_mode: "static" | "dynamic"; qr_interval_seconds: number
  gps_required: boolean; multiple_locations: boolean
  latitude: number | null; longitude: number | null; radius_m: number
  allow_corrections: boolean
}
export type WorkSchedule = {
  id: Id; effective_from: IsoDate; start_time: string; end_time: string; break_start: string | null; break_end: string | null
  /** ISO weekdays, 1 = Monday. */
  work_days: number[]; grace_minutes: number
}
export type Holiday = { id: Id; date: IsoDate; name: string }
export type AuditEntry = {
  id: Id; actor: string; action: string; entity_type: string; entity_label: string
  changes: Record<string, [string | null, string | null]> | null; reason: string | null; created_at: IsoDateTime
}

// ── Backup & restore ─────────────────────────────────────────────────────────

export type BackupStatus = "queued" | "running" | "checking" | "completed" | "incomplete" | "failed" | "damaged"
export type Backup = {
  id: Id; name: string; type: "manual" | "automatic" | "safety" | "uploaded"; kind: "full" | "database"; status: BackupStatus
  size_bytes: number | null; created_at: IsoDateTime; finished_at: IsoDateTime | null; created_by: string; error: string | null
  offsite: "copied" | "failed" | null; checked_at: IsoDateTime | null
  info: {
    records?: number; files?: number; files_bytes?: number; postgres?: number; revision?: string; problem_count?: number; problems?: string[]
    /** Why this server can't restore it. Known after a check. */
    incompatible?: string | null
  }
}
export type JobProgress = {
  id: Id; kind: "backup" | "check" | "restore" | "undo"; status: "queued" | "running" | "succeeded" | "failed"
  phase: string | null; progress: number; error: string | null
}
export type BackupJob = JobProgress & {
  backup_id: Id | null; backup_name: string | null; created_at: IsoDateTime; finished_at: IsoDateTime | null; created_by: string; can_undo: boolean
  /** Only in the answer for one job. */
  safety_backup?: string | null; log?: { at: IsoDateTime; message: string }[]
}
export type BackupOverview = {
  /** False without an encryption key on the server. */
  available: boolean; worker_online: boolean; offsite_available: boolean
  last_success_at: IsoDateTime | null; last_status: BackupStatus | null; total: number; size_bytes: number; free_bytes: number
  next_run_at: IsoDateTime | null; active_job: BackupJob | null
}
export type BackupSchedule = {
  enabled: boolean; frequency: "daily" | "weekly" | "monthly"
  /** 1 = Monday */
  weekday: number; day: number; time: string; timezone: string
  retention_days: number; include_documents: boolean; offsite: boolean; next_run_at: IsoDateTime | null
}

// ── Telegram ─────────────────────────────────────────────────────────────────

export type TelegramDestination = { id: Id; name: string; chat_id: string; topic_id: number | null; is_default: boolean }
export type TelegramConfiguration = {
  available: boolean; enabled: boolean
  /** The token itself is never sent back. */
  has_token: boolean; bot_username: string | null; language: "en" | "km" | "both"; status: "not_set_up" | "connected" | "error"
  last_test_at: IsoDateTime | null; last_error: string | null; destinations: TelegramDestination[]
}
export type TelegramTestResult = { bot_username: string; destinations: { name: string; ok: boolean; message: string }[] }
export type TelegramEvents = {
  destinations: { id: Id; name: string; is_default: boolean }[]
  /** Without a destination an event goes to the default one. */
  events: { event: string; group: string; enabled: boolean; destination_id: Id | null }[]
}
export type TelegramTemplate = { event: string; group: string; variables: string[]; customised: boolean; en: string; km: string }
export type TelegramDelivery = {
  id: Id; event: string; destination: string; status: "pending" | "sending" | "sent" | "failed" | "cancelled"
  attempts: number; error: string | null; created_at: IsoDateTime; sent_at: IsoDateTime | null
}
export type TelegramAccount = { available: boolean; linked: boolean; blocked: boolean; username: string | null; linked_at: IsoDateTime | null }
