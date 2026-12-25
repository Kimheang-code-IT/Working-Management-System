import type { ListTone } from "@/components/shared/list-table";
import type { NotificationType } from "@/lib/api/types";

/** English label and colour of every status the API uses. Shared by tables, filters, forms and reports. */
type Label = { label: string; tone: ListTone };

export const STATUS: Record<string, Label> = {
  // projects
  planning: { label: "Planning", tone: "neutral" },
  active: { label: "Active", tone: "success" },
  on_hold: { label: "On hold", tone: "warning" },
  completed: { label: "Completed", tone: "info" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  // tasks
  todo: { label: "To Do", tone: "neutral" },
  in_progress: { label: "In Progress", tone: "info" },
  in_review: { label: "In Review", tone: "warning" },
  done: { label: "Done", tone: "success" },
  // priorities
  low: { label: "Low", tone: "neutral" },
  medium: { label: "Medium", tone: "info" },
  high: { label: "High", tone: "warning" },
  urgent: { label: "Urgent", tone: "danger" },
  // people
  inactive: { label: "Inactive", tone: "neutral" },
  resigned: { label: "Resigned", tone: "danger" },
  // attendance
  present: { label: "Present", tone: "success" },
  working: { label: "Working", tone: "info" },
  late: { label: "Late", tone: "warning" },
  early_departure: { label: "Left early", tone: "warning" },
  missing_checkout: { label: "Missing check-out", tone: "danger" },
  absent: { label: "Absent", tone: "danger" },
  not_checked_in: { label: "Not checked in", tone: "neutral" },
  on_leave: { label: "On leave", tone: "info" },
  holiday: { label: "Holiday", tone: "neutral" },
  day_off: { label: "Day off", tone: "neutral" },
  enabled: { label: "On", tone: "success" },
  disabled: { label: "Off", tone: "neutral" },
  revoked: { label: "Revoked", tone: "danger" },
  // requests
  pending: { label: "Pending", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  leave: { label: "Leave", tone: "info" },
  permission: { label: "Permission", tone: "neutral" },
  late_arrival: { label: "Late arrival", tone: "neutral" },
  temporary_absence: { label: "Temporary absence", tone: "neutral" },
  full: { label: "Full day", tone: "neutral" },
  morning: { label: "Morning", tone: "neutral" },
  afternoon: { label: "Afternoon", tone: "neutral" },
  // backups and messages
  queued: { label: "Waiting", tone: "neutral" },
  running: { label: "Running", tone: "info" },
  checking: { label: "Checking", tone: "info" },
  incomplete: { label: "Incomplete", tone: "warning" },
  failed: { label: "Failed", tone: "danger" },
  damaged: { label: "Damaged", tone: "danger" },
  succeeded: { label: "Succeeded", tone: "success" },
  sending: { label: "Sending", tone: "info" },
  sent: { label: "Sent", tone: "success" },
  connected: { label: "Connected", tone: "success" },
  error: { label: "Error", tone: "danger" },
  // meetings
  scheduled: { label: "Scheduled", tone: "info" },
};

export const labelOf = (value: string): string => STATUS[value]?.label ?? value;
export const optionsOf = (values: readonly string[]) => values.map((value) => ({ value, label: labelOf(value) }));

export const PROJECT_STATUSES = ["planning", "active", "on_hold", "completed", "cancelled"] as const;
export const TASK_STATUSES = ["todo", "in_progress", "in_review", "done", "cancelled"] as const;
export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export const EMPLOYEE_STATUSES = ["active", "inactive", "resigned"] as const;
export const REQUEST_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;
export const MEETING_STATUSES = ["scheduled", "completed", "cancelled"] as const;
export const PERMISSION_TYPES = ["late_arrival", "early_departure", "temporary_absence"] as const;
export const DAY_STATUSES = ["present", "working", "late", "early_departure", "missing_checkout", "absent", "not_checked_in", "on_leave", "holiday", "day_off"] as const;

export const MODULE_LABEL: Record<string, string> = {
  projects: "Projects & tasks",
  attendance: "Attendance",
  requests: "Leave & Permission",
  documents: "Documents",
  meetings: "Meetings",
  reports: "Reports",
};

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export const NOTIFICATION_LABEL: Record<NotificationType, { label: string; hint: string }> = {
  task_assigned: { label: "Tasks assigned to me", hint: "When someone gives you a task." },
  request_submitted: { label: "Requests to approve", hint: "When someone you manage asks for leave or permission." },
  request_decided: { label: "Decisions on my requests", hint: "When your request is approved, rejected or cancelled." },
  document_shared: { label: "Documents shared with me", hint: "When someone shares a file or folder with you." },
  meeting_scheduled: { label: "Meeting invitations", hint: "When you are invited or a meeting changes." },
  meeting_reminder: { label: "Meeting reminders", hint: "The day before a meeting starts." },
  missing_checkout: { label: "Missing check-out", hint: "When you didn't check out the day before." },
};

export const BACKUP_TYPE: Record<string, string> = { manual: "Manual", automatic: "Automatic", safety: "Safety", uploaded: "Uploaded" };
export const BACKUP_KIND: Record<string, string> = { full: "Full system", database: "Database only" };
/** What the server is doing in a backup or restore job. */
export const JOB_PHASE: Record<string, string> = {
  database: "Saving the database", files: "Saving the documents", checking: "Checking every part", offsite: "Copying off the server",
  restoring: "Restoring next to the current database", verifying: "Comparing with the backup", safety: "Making the safety backup",
  switching: "Switching to the restored database", finishing: "Finishing",
};

export const TELEGRAM_GROUP: Record<string, string> = {
  attendance: "Attendance", requests: "Leave & Permission", projects: "Projects & tasks", meetings: "Meetings", documents: "Documents", system: "System",
};
const TELEGRAM_EVENT: Record<string, string> = {
  "attendance.check_in": "Check-in", "attendance.check_out": "Check-out", "attendance.late": "Late arrival", "attendance.early": "Left early",
  "attendance.absent": "Absent employees", "attendance.missing_checkout": "Missing check-out", "attendance.summary": "Daily summary",
  "request.submitted": "New request", "request.approved": "Request approved", "request.rejected": "Request rejected",
  "project.created": "New project", "task.assigned": "Task assigned", "task.due": "Task due tomorrow", "task.overdue": "Task overdue", "task.completed": "Task completed",
  "meeting.created": "New meeting", "meeting.reminder": "Meeting reminder", "meeting.rescheduled": "Meeting moved", "meeting.cancelled": "Meeting cancelled",
  "document.shared": "Document shared", "document.uploaded": "Document uploaded",
  "backup.succeeded": "Backup succeeded", "backup.failed": "Backup failed", "restore.succeeded": "Restore succeeded", "restore.failed": "Restore failed",
  "system.alert": "Important alert", test: "Test message",
};
export const telegramEventLabel = (event: string): string => TELEGRAM_EVENT[event] ?? (event.startsWith("personal.") ? "Personal message" : event);
