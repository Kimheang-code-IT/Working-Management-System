"""Messages that no click causes: attendance after work, tasks that become due and meetings that start soon.

Runs every minute. Each message has a key made of what it is about, so running again never repeats one.
"""

import uuid
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.deps import Ctx, system_ctx
from app.models import (
    Employee,
    Meeting,
    Task,
    TelegramLinkCode,
    TelegramOutbox,
    TelegramSettings,
    Workspace,
)
from app.services.attendance import Calendar, days_of, summary_of
from app.services.telegram import local_now, publish, wants

AFTER_WORK = timedelta(minutes=30)
MORNING = 8  # hour from which task reminders are sent
KEEP_LOGS = timedelta(days=90)
NAMES = 30
DAILY = ("attendance.summary", "attendance.absent", "attendance.missing_checkout")
# Worked out already, so a large workspace isn't computed every minute. After a restart the keys prevent repeats.
_told: set[tuple[uuid.UUID, str, date]] = set()


def run(db: Session, now: datetime | None = None) -> None:
    now = now or datetime.now(UTC)
    db.execute(delete(TelegramLinkCode).where(TelegramLinkCode.expires_at < now - timedelta(days=1)))
    db.execute(
        delete(TelegramOutbox).where(
            TelegramOutbox.created_at < now - KEEP_LOGS, TelegramOutbox.status.in_(("sent", "failed", "cancelled"))
        )
    )
    active = select(Workspace).join(TelegramSettings, TelegramSettings.workspace_id == Workspace.id)
    for workspace in db.scalars(active.where(TelegramSettings.enabled)).unique().all():
        ctx = system_ctx(db, workspace)
        if ctx.module_on("attendance"):
            attendance(ctx, now)
        if ctx.module_on("projects"):
            tasks(ctx, now)
        if ctx.module_on("meetings"):
            meetings(ctx, now)
    db.commit()


def names(days: list[dict]) -> dict[str, object]:
    people = [d["employee"]["name"] for d in days]
    more = f" +{len(people) - NAMES}" if len(people) > NAMES else ""
    return {"employees": ", ".join(people[:NAMES]) + more, "count": len(people)}


def attendance(ctx: Ctx, now: datetime) -> None:
    today = now.astimezone(ctx.tz).date()
    calendar = Calendar(ctx, today, today, [])
    if not calendar.works(today) or now < calendar.at(today, calendar.schedule(today).end_time) + AFTER_WORK:
        return
    events = [e for e in DAILY if (ctx.workspace_id, e, today) not in _told and wants(ctx.db, ctx.workspace, e)]
    if not events:
        return
    _told.update((ctx.workspace_id, e, today) for e in events)
    people = ctx.db.scalars(
        select(Employee).where(Employee.workspace_id == ctx.workspace_id, Employee.status == "active")
    )
    days = days_of(ctx, list(people.unique()), today, today, now)
    day = {"date": str(today)}
    publish(ctx.db, ctx.workspace, "attendance.summary", str(today), {**day, **summary_of(days)})
    absent = [d for d in days if d["status"] == "absent"]
    if absent:
        publish(ctx.db, ctx.workspace, "attendance.absent", str(today), {**day, **names(absent)})
    still_in = [d for d in days if d["check_in_at"] and not d["check_out_at"]]
    if still_in:
        publish(ctx.db, ctx.workspace, "attendance.missing_checkout", str(today), {**day, **names(still_in)})


def tasks(ctx: Ctx, now: datetime) -> None:
    local = now.astimezone(ctx.tz)
    if local.hour < MORNING:
        return
    today = local.date()
    # Only just overdue, so turning this on doesn't send the whole past.
    wanted = {today + timedelta(days=1): "task.due", today - timedelta(days=1): "task.overdue"}
    query = select(Task).where(
        Task.workspace_id == ctx.workspace_id,
        Task.due_date.in_(wanted),
        Task.status.not_in(("done", "cancelled")),
    )
    for task in ctx.db.scalars(query).unique().all():
        values = {
            "task": task.title,
            "project": task.project.name,
            "employee": task.assignee.name if task.assignee else "—",
            "date": str(task.due_date),
        }
        event = wanted[task.due_date]
        publish(ctx.db, ctx.workspace, event, f"{task.id}:{task.due_date}", values, f"/projects/{task.project_id}")


def meetings(ctx: Ctx, now: datetime) -> None:
    query = select(Meeting).where(
        Meeting.workspace_id == ctx.workspace_id,
        Meeting.status == "scheduled",
        Meeting.start_at > now,
        Meeting.start_at <= now + timedelta(hours=1),
    )
    for m in ctx.db.scalars(query).unique().all():
        values = {"meeting": m.title, **local_now(ctx.workspace, m.start_at)}
        publish(ctx.db, ctx.workspace, "meeting.reminder", f"{m.id}:{m.start_at}", values, f"/meetings/{m.id}")
