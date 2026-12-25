"""What Telegram can be told, with the default texts. Values never include reasons, notes, leave types, document names or
other private content: a group chat isn't the place for them, so a template can't ask for them either."""

import re
from dataclasses import dataclass

VARIABLE = re.compile(r"\{([a-z_]+)\}")
ALWAYS = ("workspace", "link")  # every template may use these


@dataclass(frozen=True)
class Event:
    group: str
    variables: tuple[str, ...]
    en: str
    km: str
    # On as soon as Telegram is set up. Everything else is a choice.
    default_on: bool = False


DAY = ("employee", "date", "time")
EVENTS: dict[str, Event] = {
    "attendance.check_in": Event(
        "attendance", DAY, "{employee} checked in at {time}.", "{employee} បានចុះវត្តមានចូលនៅម៉ោង {time}។"
    ),
    "attendance.check_out": Event(
        "attendance", DAY, "{employee} checked out at {time}.", "{employee} បានចុះវត្តមានចេញនៅម៉ោង {time}។"
    ),
    "attendance.late": Event(
        "attendance",
        (*DAY, "minutes"),
        "{employee} arrived {minutes} minutes late ({time}).",
        "{employee} មកយឺត {minutes} នាទី ({time})។",
    ),
    "attendance.early": Event(
        "attendance",
        (*DAY, "minutes"),
        "{employee} left {minutes} minutes early ({time}).",
        "{employee} ចេញមុនម៉ោង {minutes} នាទី ({time})។",
    ),
    "attendance.absent": Event(
        "attendance",
        ("employees", "count", "date"),
        "Absent on {date} ({count}): {employees}",
        "អវត្តមាននៅថ្ងៃ {date} ({count} នាក់)៖ {employees}",
    ),
    "attendance.missing_checkout": Event(
        "attendance",
        ("employees", "count", "date"),
        "No check-out on {date} ({count}): {employees}",
        "មិនបានចុះវត្តមានចេញនៅថ្ងៃ {date} ({count} នាក់)៖ {employees}",
    ),
    "attendance.summary": Event(
        "attendance",
        ("date", "expected", "present", "late", "on_leave", "absent"),
        "Attendance on {date}\nExpected: {expected}\nPresent: {present}\nLate: {late}\n"
        "On leave: {on_leave}\nAbsent: {absent}",
        "វត្តមាននៅថ្ងៃ {date}\nត្រូវមក៖ {expected}\nមានវត្តមាន៖ {present}\nមកយឺត៖ {late}\n"
        "ច្បាប់៖ {on_leave}\nអវត្តមាន៖ {absent}",
    ),
    "request.submitted": Event(
        "requests",
        ("employee", "dates"),
        "New request from {employee} for {dates}.\n{link}",
        "មានសំណើថ្មីពី {employee} សម្រាប់ {dates}។\n{link}",
    ),
    "request.approved": Event(
        "requests",
        ("employee", "dates"),
        "The request of {employee} for {dates} was approved.",
        "សំណើរបស់ {employee} សម្រាប់ {dates} ត្រូវបានអនុម័ត។",
    ),
    "request.rejected": Event(
        "requests",
        ("employee", "dates"),
        "The request of {employee} for {dates} was rejected.",
        "សំណើរបស់ {employee} សម្រាប់ {dates} ត្រូវបានបដិសេធ។",
    ),
    "project.created": Event(
        "projects",
        ("project", "employee"),
        "New project: {project}, led by {employee}.\n{link}",
        "គម្រោងថ្មី៖ {project} ដឹកនាំដោយ {employee}។\n{link}",
    ),
    "task.assigned": Event(
        "projects",
        ("task", "project", "employee", "date"),
        "{employee} has a new task in {project}: {task}\n{link}",
        "{employee} មានកិច្ចការថ្មីក្នុង {project}៖ {task}\n{link}",
    ),
    "task.due": Event(
        "projects",
        ("task", "project", "employee", "date"),
        "Due tomorrow ({date}): {task}, {employee}\n{link}",
        "ត្រូវបញ្ចប់ថ្ងៃស្អែក ({date})៖ {task}, {employee}\n{link}",
    ),
    "task.overdue": Event(
        "projects",
        ("task", "project", "employee", "date"),
        "Overdue since {date}: {task}, {employee}\n{link}",
        "ហួសកំណត់តាំងពី {date}៖ {task}, {employee}\n{link}",
    ),
    "task.completed": Event(
        "projects",
        ("task", "project", "employee", "date"),
        "Done in {project}: {task}\n{link}",
        "បានបញ្ចប់ក្នុង {project}៖ {task}\n{link}",
    ),
    "meeting.created": Event(
        "meetings",
        ("meeting", "date", "time"),
        "New meeting: {meeting}, {date} at {time}.\n{link}",
        "ប្រជុំថ្មី៖ {meeting} ថ្ងៃ {date} ម៉ោង {time}។\n{link}",
    ),
    "meeting.reminder": Event(
        "meetings",
        ("meeting", "date", "time"),
        "Starting soon: {meeting} at {time}.\n{link}",
        "ជិតចាប់ផ្តើម៖ {meeting} ម៉ោង {time}។\n{link}",
    ),
    "meeting.rescheduled": Event(
        "meetings",
        ("meeting", "date", "time"),
        "{meeting} was moved to {date} at {time}.\n{link}",
        "{meeting} ត្រូវបានប្តូរទៅថ្ងៃ {date} ម៉ោង {time}។\n{link}",
    ),
    "meeting.cancelled": Event(
        "meetings",
        ("meeting", "date", "time"),
        "Cancelled: {meeting}, {date} at {time}.",
        "បានលុបចោល៖ {meeting} ថ្ងៃ {date} ម៉ោង {time}។",
    ),
    "document.shared": Event(
        "documents",
        ("employee",),
        "{employee} shared a document. Sign in to see it.\n{link}",
        "{employee} បានចែករំលែកឯកសារមួយ។ សូមចូលប្រព័ន្ធដើម្បីមើល។\n{link}",
    ),
    "document.uploaded": Event(
        "documents",
        ("employee",),
        "{employee} uploaded a document.\n{link}",
        "{employee} បានផ្ទុកឡើងឯកសារមួយ។\n{link}",
    ),
    "backup.succeeded": Event(
        "system",
        ("name", "size", "date", "time"),
        "Backup finished: {name} ({size}).",
        "ការបម្រុងទុកបានបញ្ចប់៖ {name} ({size})។",
        True,
    ),
    "backup.failed": Event(
        "system",
        ("name", "error", "date", "time"),
        "Backup failed: {name}. {error}",
        "ការបម្រុងទុកបានបរាជ័យ៖ {name}។ {error}",
        True,
    ),
    "restore.succeeded": Event(
        "system",
        ("name", "date", "time"),
        "The system was restored from {name}. Everyone has to sign in again.",
        "ប្រព័ន្ធត្រូវបានស្តារឡើងវិញពី {name}។ អ្នកទាំងអស់គ្នាត្រូវចូលម្តងទៀត។",
        True,
    ),
    "restore.failed": Event(
        "system",
        ("name", "error", "date", "time"),
        "Restoring {name} failed. Nothing was changed. {error}",
        "ការស្តារ {name} បានបរាជ័យ។ គ្មានអ្វីផ្លាស់ប្តូរទេ។ {error}",
        True,
    ),
    "system.alert": Event(
        "system", ("message", "date", "time"), "Important: {message}", "សំខាន់៖ {message}", True
    ),
}

# To one person, for the entries of their in-app inbox. Deliberately without any detail.
PERSONAL = {
    "task_assigned": ("You have a new task.", "អ្នកមានកិច្ចការថ្មី។"),
    "request_submitted": ("A request is waiting for your decision.", "មានសំណើកំពុងរង់ចាំការសម្រេចរបស់អ្នក។"),
    "request_decided": ("There is a decision on your request.", "មានការសម្រេចលើសំណើរបស់អ្នក។"),
    "document_shared": ("Someone shared a document with you.", "មានគេចែករំលែកឯកសារជាមួយអ្នក។"),
    "meeting_scheduled": ("You were invited to a meeting, or it changed.", "អ្នកត្រូវបានអញ្ជើញចូលប្រជុំ ឬប្រជុំមានការផ្លាស់ប្តូរ។"),
    "meeting_reminder": ("You have a meeting soon.", "អ្នកមានប្រជុំឆាប់ៗនេះ។"),
    "missing_checkout": ("You didn't check out on your last work day.", "អ្នកមិនបានចុះវត្តមានចេញនៅថ្ងៃធ្វើការចុងក្រោយទេ។"),
}

# For the preview; nothing here is real.
SAMPLE = {
    "employee": "Bopha Meas", "employees": "Bopha Meas, Rithy Sok", "count": "2", "date": "2026-10-07", "time": "08:12",
    "minutes": "12", "expected": "24", "present": "21", "late": "3", "on_leave": "1", "absent": "2",
    "dates": "2026-10-12 – 2026-10-13", "project": "Office Relocation", "task": "Book the movers", "meeting": "Weekly review",
    "name": "wms-full-20261007-010000", "size": "84 MB", "error": "There isn't enough free space for a backup.",
    "message": "The bot token is no longer valid.",
}  # fmt: skip


def allowed(event: str) -> tuple[str, ...]:
    return (*EVENTS[event].variables, *ALWAYS)


def unknown_variables(event: str, text: str) -> list[str]:
    return sorted({v for v in VARIABLE.findall(text) if v not in allowed(event)})


def fill(event: str, text: str, values: dict[str, object]) -> str:
    """Only replaces known names, once: a value that looks like a variable stays plain text."""
    names = allowed(event)
    return VARIABLE.sub(lambda m: str(values.get(m[1], "")) if m[1] in names else m[0], text)
