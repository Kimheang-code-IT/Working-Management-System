import type { ListTone } from "@/components/shared/list-table";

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
