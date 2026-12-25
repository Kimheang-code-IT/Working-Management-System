"""Workspace settings, schedules, holidays, lookups, notifications and the audit history."""

import re
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo, available_timezones

from fastapi import APIRouter, Query
from pydantic import Field, ValidationError
from sqlalchemy import func, or_, select, update

from app.core.api import In, Pages, changed, find, text
from app.core.deps import Ctx, Member, allow
from app.core.errors import conflict, invalid
from app.core.permissions import MODULE_NEEDS
from app.models import (
    MODULES,
    NOTIFICATION_TYPES,
    AttendanceRecord,
    AttendanceStation,
    AuditLog,
    Department,
    Employee,
    Holiday,
    LeaveType,
    Notification,
    WorkSchedule,
)
from app.schemas import AttendanceSettings, TimeText
from app.services.attendance import rules_of
from app.services.audit import audit
from app.services.notify import notify

router = APIRouter(tags=["workspace"])

ViewSettings = Annotated[Ctx, allow("settings.view")]
ManageSettings = Annotated[Ctx, allow("settings.manage")]


@router.get("/workspaces")
def workspaces(ctx: Member):
    w = ctx.workspace
    roles = [r.name for r in ctx.membership.roles]
    return [{"id": w.id, "name": w.name, "logo_url": w.logo_url, "roles": roles, "current": True}]


# ── Settings ────────────────────────────────────────────────────────────────


class SettingsIn(In):
    name: text(80) | None = None
    logo_url: str | None = Field(None, max_length=400_000)
    timezone: str | None = None
    locale: Literal["en", "km"] | None = None
    modules: dict[Literal[MODULES], bool] | None = None
    notifications: dict[Literal[NOTIFICATION_TYPES], bool] | None = None
    attendance: dict[str, Any] | None = None


def settings_out(ctx: Ctx) -> dict[str, Any]:
    w, s = ctx.workspace, ctx.workspace.settings
    return {
        "name": w.name,
        "logo_url": w.logo_url,
        "timezone": s.timezone,
        "locale": s.locale,
        "modules": s.modules,
        "notifications": s.notifications,
        "attendance": rules_of(ctx).model_dump(),
    }


def attendance_settings(ctx: Ctx, patch: dict[str, Any]) -> dict[str, Any]:
    try:
        new = AttendanceSettings(**{**rules_of(ctx).model_dump(), **patch})
    except ValidationError as error:
        first = error.errors()[0]
        field = str(first["loc"][0]) if first["loc"] else "attendance"
        raise invalid(field, first["msg"].removeprefix("Value error, ")) from None
    live = select(func.count()).where(
        AttendanceStation.workspace_id == ctx.workspace_id,
        AttendanceStation.is_enabled,
        AttendanceStation.revoked_at.is_(None),
    )
    if new.qr_required and not rules_of(ctx).qr_required and not ctx.db.scalar(live):
        raise conflict("Add a QR station first, or nobody could check in.")
    if new.gps_required and new.multiple_locations and ctx.db.scalar(live.where(AttendanceStation.latitude.is_(None))):
        raise conflict("Give every QR station a position before turning on the location check.")
    return new.model_dump()


@router.get("/settings")
def get_workspace_settings(ctx: ViewSettings):
    return settings_out(ctx)


@router.patch("/settings")
def update_settings(body: SettingsIn, ctx: ManageSettings):
    w, s = ctx.workspace, ctx.workspace.settings
    values = body.model_dump(exclude_unset=True)
    if any(v is None for k, v in values.items() if k != "logo_url"):
        raise invalid("settings", "A setting can't be empty.")
    if "timezone" in values and values["timezone"] not in available_timezones():
        raise invalid("timezone", "Choose a time zone.")
    logo = values.get("logo_url")
    if logo and not re.fullmatch(r"data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+", logo):
        raise invalid("logo_url", "That image can't be used.")
    if "attendance" in values:
        values["attendance"] = attendance_settings(ctx, values["attendance"])
    for key in ("modules", "notifications"):
        if key in values:
            values[key] = {**getattr(s, key), **values[key]}
    for module, needs in MODULE_NEEDS.items():
        modules = values.get("modules", {})
        if modules.get(module) and not all(modules.get(n) for n in needs):
            raise conflict("Leave & Permission needs Attendance. Turn Leave & Permission off first.")
    before = {k: getattr(s, k) for k in ("modules", "notifications", "attendance") if k in values}
    changes = changed(w, {k: v for k, v in values.items() if k in ("name", "logo_url")})
    if "logo_url" in changes:
        changes["logo_url"] = ["old image", "new image"]
    changes |= changed(s, {k: v for k, v in values.items() if k not in ("name", "logo_url")})
    # Say which switch changed instead of repeating whole groups.
    for group, old in before.items():
        if changes.pop(group, None):
            new = getattr(s, group)
            changes |= {f"{group}.{k}": [str(old.get(k)), str(new[k])] for k in new if old.get(k) != new[k]}
    if changes:
        audit(ctx, "update", "settings", None, "Workspace settings", changes)
    ctx.db.commit()
    return settings_out(ctx)


class ScheduleIn(In):
    effective_from: date
    start_time: TimeText
    end_time: TimeText
    break_start: TimeText | None = None
    break_end: TimeText | None = None
    work_days: Annotated[list[Annotated[int, Field(ge=1, le=7)]], Field(min_length=1, max_length=7)]
    grace_minutes: Annotated[int, Field(ge=0, le=120)]


def schedule_out(s: WorkSchedule) -> dict[str, Any]:
    clocks = ("start_time", "end_time", "break_start", "break_end")
    return {
        **{k: getattr(s, k) for k in ("id", "effective_from", "work_days", "grace_minutes")},
        **{k: getattr(s, k) and f"{getattr(s, k):%H:%M}" for k in clocks},
    }


@router.get("/work-schedules")
def schedules(ctx: ViewSettings):
    query = select(WorkSchedule).where(WorkSchedule.workspace_id == ctx.workspace_id)
    return [schedule_out(s) for s in ctx.db.scalars(query.order_by(WorkSchedule.effective_from.desc()))]


@router.post("/work-schedules", status_code=201)
def add_schedule(body: ScheduleIn, ctx: ManageSettings):
    """A new schedule applies from its date on, so earlier attendance keeps the hours of its time."""
    if body.effective_from < ctx.today():
        raise invalid("effective_from", "A new schedule can only start today or later.")
    if body.end_time <= body.start_time:
        raise invalid("end_time", "Work must end after it starts.")
    if (body.break_start is None) != (body.break_end is None):
        raise invalid("break_end", "Enter both the start and end of the break.")
    if body.break_start and not body.start_time < body.break_start < body.break_end < body.end_time:
        raise invalid("break_end", "The break must be inside working hours.")
    values = body.model_dump() | {"work_days": sorted(set(body.work_days))}
    for key in ("start_time", "end_time", "break_start", "break_end"):
        values[key] = values[key] and datetime.strptime(values[key], "%H:%M").time()
    row = ctx.db.scalar(
        select(WorkSchedule).where(
            WorkSchedule.workspace_id == ctx.workspace_id, WorkSchedule.effective_from == body.effective_from
        )
    )
    if row:
        changed(row, values)
    else:
        row = WorkSchedule(workspace_id=ctx.workspace_id, **values)
        ctx.db.add(row)
    ctx.db.flush()
    audit(ctx, "create", "schedule", row, f"Work schedule from {body.effective_from}")
    ctx.db.commit()
    return schedule_out(row)


class HolidayIn(In):
    date: date
    name: text(100)


def holiday_out(h: Holiday) -> dict[str, Any]:
    return {"id": h.id, "date": h.date, "name": h.name}


@router.get("/holidays")
def holidays(ctx: Member, year: Annotated[int | None, Query(ge=2000, le=2100)] = None):
    query = select(Holiday).where(Holiday.workspace_id == ctx.workspace_id).order_by(Holiday.date)
    if year:
        query = query.where(func.extract("year", Holiday.date) == year)
    return [holiday_out(h) for h in ctx.db.scalars(query)]


@router.post("/holidays", status_code=201)
def add_holiday(body: HolidayIn, ctx: ManageSettings):
    row = Holiday(workspace_id=ctx.workspace_id, **body.model_dump())
    ctx.db.add(row)
    ctx.db.flush()
    audit(ctx, "create", "holiday", row, row.name)
    ctx.db.commit()
    return holiday_out(row)


@router.patch("/holidays/{id}")
def update_holiday(id: uuid.UUID, body: HolidayIn, ctx: ManageSettings):
    row = find(ctx, Holiday, id, "Holiday")
    audit(ctx, "update", "holiday", row, row.name, changed(row, body.model_dump()))
    ctx.db.commit()
    return holiday_out(row)


@router.delete("/holidays/{id}", status_code=204)
def remove_holiday(id: uuid.UUID, ctx: ManageSettings):
    row = find(ctx, Holiday, id, "Holiday")
    audit(ctx, "delete", "holiday", row, row.name)
    ctx.db.delete(row)
    ctx.db.commit()


# ── Lookups ─────────────────────────────────────────────────────────────────


@router.get("/leave-types")
def leave_types(ctx: Member):
    rows = ctx.db.scalars(select(LeaveType).where(LeaveType.workspace_id == ctx.workspace_id).order_by(LeaveType.name))
    keys = ("id", "name", "is_paid", "track_balance", "is_active")
    return [{**{k: getattr(t, k) for k in keys}, "days_per_year": float(t.days_per_year)} for t in rows]


@router.get("/directory")
def directory(ctx: Member):
    """What any signed-in person may see, for pickers."""
    query = select(Employee).where(Employee.workspace_id == ctx.workspace_id, Employee.status == "active")
    return [
        {
            "id": e.id,
            "name": e.name,
            "position": e.position and e.position.name,
            "department": e.department and e.department.name,
            "user_id": e.user_id,
        }
        for e in ctx.db.scalars(query.order_by(Employee.name)).unique()
    ]


@router.get("/departments")
def departments(ctx: Annotated[Ctx, allow("employees.view")]):
    count = (
        select(func.count())
        .where(Employee.department_id == Department.id, Employee.status == "active")
        .scalar_subquery()
    )
    rows = ctx.db.execute(
        select(Department, count).where(Department.workspace_id == ctx.workspace_id).order_by(Department.name)
    )
    return [
        {
            "id": d.id,
            "name": d.name,
            "description": d.description,
            "head": d.head and {"id": d.head.id, "name": d.head.name},
            "employee_count": n,
        }
        for d, n in rows
    ]


# ── Notifications ───────────────────────────────────────────────────────────


def remind_missing_checkout(ctx: Ctx) -> None:
    """Written when the inbox is read, once per day that was left open."""
    if not ctx.module_on("attendance") or not ctx.employee:
        return
    today = ctx.today()
    open_days = ctx.db.scalars(
        select(AttendanceRecord).where(
            AttendanceRecord.employee_id == ctx.employee.id,
            AttendanceRecord.check_out_at.is_(None),
            AttendanceRecord.work_date.between(today - timedelta(days=7), today - timedelta(days=1)),
        )
    )
    for r in open_days:
        message = f"You checked in at {r.check_in_at.astimezone(ctx.tz):%H:%M} on {r.work_date} but didn't check out."
        key = f"checkout:{r.id}"
        notify(
            ctx.db, ctx.workspace, [ctx.user.id], "missing_checkout", "Missing check-out", message, "/attendance", key
        )
    ctx.db.commit()


@router.get("/notifications")
def notifications(ctx: Member, paging: Pages, unread: bool = False):
    remind_missing_checkout(ctx)
    mine = select(Notification).where(
        Notification.user_id == ctx.user.id, Notification.workspace_id == ctx.workspace_id
    )
    query = mine.order_by(Notification.created_at.desc(), Notification.id)
    rows, total = paging.run(ctx, query.where(Notification.read_at.is_(None)) if unread else query)
    keys = ("id", "type", "title", "message", "link", "read_at", "created_at")
    open_count = ctx.db.scalar(select(func.count()).select_from(mine.where(Notification.read_at.is_(None)).subquery()))
    return {**paging.result([{k: getattr(n, k) for k in keys} for n in rows], total), "unread": open_count}


def mark_read(ctx: Ctx, *where: Any) -> None:
    ctx.db.execute(
        update(Notification)
        .where(
            Notification.user_id == ctx.user.id,
            Notification.workspace_id == ctx.workspace_id,
            Notification.read_at.is_(None),
            *where,
        )
        .values(read_at=datetime.now(UTC))
    )
    ctx.db.commit()


@router.post("/notifications/read-all", status_code=204)
def read_all(ctx: Member):
    mark_read(ctx)


@router.post("/notifications/{id}/read", status_code=204)
def read_one(id: uuid.UUID, ctx: Member):
    mark_read(ctx, Notification.id == id)


# ── Audit history ───────────────────────────────────────────────────────────


@router.get("/audit-logs")
def audit_logs(
    ctx: Annotated[Ctx, allow("audit.view")],
    paging: Pages,
    entity_type: Annotated[str | None, Query(max_length=30)] = None,
    date_from: date | None = None,
    date_to: date | None = None,
):
    query = select(AuditLog).where(AuditLog.workspace_id == ctx.workspace_id)
    if paging.q:
        query = query.where(or_(AuditLog.actor_name.ilike(paging.like()), AuditLog.entity_label.ilike(paging.like())))
    if entity_type:
        query = query.where(AuditLog.entity_type == entity_type)
    midnight = lambda d: datetime(d.year, d.month, d.day, tzinfo=ZoneInfo(ctx.workspace.settings.timezone))  # noqa: E731
    if date_from:
        query = query.where(AuditLog.created_at >= midnight(date_from))
    if date_to:
        query = query.where(AuditLog.created_at < midnight(date_to + timedelta(days=1)))
    order = {
        "created_at": AuditLog.created_at,
        "actor": AuditLog.actor_name,
        "action": AuditLog.action,
        "entity_type": AuditLog.entity_type,
        "entity_label": AuditLog.entity_label,
    }
    rows, total = paging.run(ctx, query.order_by(*paging.order(order, "-created_at", AuditLog.id)))
    keys = ("id", "action", "entity_type", "entity_label", "changes", "reason", "created_at")
    return paging.result([{**{k: getattr(a, k) for k in keys}, "actor": a.actor_name} for a in rows], total)
