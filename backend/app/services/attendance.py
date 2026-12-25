"""Attendance rules. Statuses, hours and lateness are always worked out here from the records, never stored."""

import math
import uuid
from collections import defaultdict
from collections.abc import Iterable
from datetime import UTC, date, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import select

from app.core.deps import Ctx
from app.core.errors import ApiError, conflict, forbidden
from app.models import (
    AttendanceCorrection,
    AttendanceRecord,
    AttendanceStation,
    Employee,
    EmployeeRequest,
    Holiday,
    WorkSchedule,
)
from app.schemas import AttendanceSettings
from app.services.telegram import on, publish

# A second scan this soon after checking in is an accident, not the end of a working day.
MIN_STAY = timedelta(minutes=5)


def rules_of(ctx: Ctx) -> AttendanceSettings:
    return AttendanceSettings(**(ctx.workspace.settings.attendance or {}))


def minutes(start: datetime, end: datetime) -> int:
    return max(0, int((end - start).total_seconds() // 60))


def metres(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Distance along the earth's surface (haversine)."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 6_371_000 * 2 * math.asin(min(1.0, math.sqrt(a)))


class Calendar:
    """Schedules, holidays and approved requests of a period, loaded once for however many days are asked."""

    def __init__(self, ctx: Ctx, start: date, end: date, employee_ids: Iterable[uuid.UUID]):
        self.tz: ZoneInfo = ctx.tz
        self.schedules = ctx.db.scalars(
            select(WorkSchedule)
            .where(WorkSchedule.workspace_id == ctx.workspace_id, WorkSchedule.effective_from <= end)
            .order_by(WorkSchedule.effective_from.desc())
        ).all()
        holidays = select(Holiday).where(Holiday.workspace_id == ctx.workspace_id, Holiday.date.between(start, end))
        self.holidays = {h.date: h.name for h in ctx.db.scalars(holidays)}
        self.approved: dict[uuid.UUID, list[EmployeeRequest]] = defaultdict(list)
        for r in ctx.db.scalars(
            select(EmployeeRequest).where(
                EmployeeRequest.workspace_id == ctx.workspace_id,
                EmployeeRequest.employee_id.in_(list(employee_ids)),
                EmployeeRequest.status == "approved",
                EmployeeRequest.start_date <= end,
                EmployeeRequest.end_date >= start,
            )
        ):
            self.approved[r.employee_id].append(r)

    def schedule(self, day: date) -> WorkSchedule | None:
        return next((s for s in self.schedules if s.effective_from <= day), None)

    def works(self, day: date) -> bool:
        schedule = self.schedule(day)
        return bool(schedule) and day.isoweekday() in schedule.work_days and day not in self.holidays

    def at(self, day: date, clock: time) -> datetime:
        return datetime.combine(day, clock, self.tz).astimezone(UTC)

    def day(self, employee_id: uuid.UUID, day: date, record: AttendanceRecord | None, now: datetime) -> dict[str, Any]:
        """Status and minutes of one employee's day."""
        schedule = self.schedule(day)
        approved = [r for r in self.approved[employee_id] if r.start_date <= day <= r.end_date]
        parts = {r.day_part for r in approved if r.kind == "leave"}
        morning_off, afternoon_off = bool(parts & {"full", "morning"}), bool(parts & {"full", "afternoon"})
        on_leave = morning_off and afternoon_off
        working = self.works(day)
        start = end = None
        if schedule:
            # Half-day leave moves the expected start or end to the break.
            start = self.at(day, schedule.break_end if morning_off and schedule.break_end else schedule.start_time)
            end = self.at(day, schedule.break_start if afternoon_off and schedule.break_start else schedule.end_time)
        result = {"worked_minutes": 0, "late_minutes": 0, "early_minutes": 0, "excused_minutes": 0}

        if not record:
            if day in self.holidays:
                status = "holiday"
            elif not working:
                status = "day_off"
            elif on_leave:
                status = "on_leave"
            else:  # nobody is absent before their working day has ended
                status = "absent" if now >= end else "not_checked_in"
            return {"status": status, **result}

        came, left = record.check_in_at, record.check_out_at
        if left:
            pause = 0
            if schedule and schedule.break_start:
                pause = minutes(
                    max(came, self.at(day, schedule.break_start)), min(left, self.at(day, schedule.break_end))
                )
            result["worked_minutes"] = max(0, minutes(came, left) - pause)
        if working and not on_leave:
            late = minutes(start, came)
            result["late_minutes"] = late if late > schedule.grace_minutes else 0
            result["early_minutes"] = minutes(left, end) if left else 0
            # An approved permission excuses its own interval only; the recorded times stay as they are.
            for r in approved:
                if r.kind != "permission":
                    continue
                begins, ends = self.at(day, r.start_time), self.at(day, r.end_time)
                field, excused = None, 0
                if r.permission_type == "late_arrival" and begins <= start:
                    field, excused = "late_minutes", minutes(start, ends)
                elif r.permission_type == "early_departure" and ends >= end:
                    field, excused = "early_minutes", minutes(begins, end)
                if field:
                    excused = min(result[field], excused)
                    result[field] -= excused
                    result["excused_minutes"] += excused
        if not left and day < now.astimezone(self.tz).date():
            status = "missing_checkout"
        elif result["late_minutes"]:
            status = "late"
        elif result["early_minutes"]:
            status = "early_departure"
        else:
            status = "present" if left else "working"
        return {"status": status, **result}


def employed_on(employee: Employee, day: date) -> bool:
    if day < employee.hire_date:
        return False
    return employee.status == "active" or bool(employee.end_date and day <= employee.end_date)


def days_of(ctx: Ctx, employees: list[Employee], start: date, end: date, now: datetime | None = None) -> list[dict]:
    """One entry per employee and day, newest day first; also for days nobody checked in."""
    now = now or datetime.now(UTC)
    ids = [e.id for e in employees]
    calendar = Calendar(ctx, start, end, ids)
    rows = ctx.db.scalars(
        select(AttendanceRecord).where(
            AttendanceRecord.workspace_id == ctx.workspace_id,
            AttendanceRecord.employee_id.in_(ids),
            AttendanceRecord.work_date.between(start, end),
        )
    ).all()
    records = {(r.employee_id, r.work_date): r for r in rows}
    corrected = set(
        ctx.db.scalars(
            select(AttendanceCorrection.record_id)
            .join(AttendanceRecord)
            .where(AttendanceRecord.employee_id.in_(ids), AttendanceRecord.work_date.between(start, end))
        )
    )
    stations = dict(
        ctx.db.execute(
            select(AttendanceStation.id, AttendanceStation.name).where(
                AttendanceStation.workspace_id == ctx.workspace_id
            )
        ).all()
    )
    me = ctx.employee.id if ctx.employee else None
    may_correct = rules_of(ctx).allow_corrections and ctx.can("attendance.edit")
    editable = ctx.employee_ids("attendance.edit") if may_correct else set()
    result = []
    for back in range((end - start).days + 1):
        day = end - timedelta(days=back)
        for e in employees:
            record = records.get((e.id, day))
            if not record and not employed_on(e, day):
                continue
            result.append(
                {
                    "id": record.id if record else None,
                    "employee": {"id": e.id, "name": e.name, "code": e.code},
                    "date": day,
                    "check_in_at": record.check_in_at if record else None,
                    "check_out_at": record.check_out_at if record else None,
                    "check_in_station": stations.get(record.check_in_station_id) if record else None,
                    "check_out_station": stations.get(record.check_out_station_id) if record else None,
                    "corrected": bool(record) and record.id in corrected,
                    "can_correct": may_correct and e.id != me and (editable is None or e.id in editable),
                    **calendar.day(e.id, day, record, now),
                }
            )
    return result


def summary_of(days: list[dict]) -> dict[str, int]:
    """Numbers of one day. People with a day off only count when they came anyway."""
    days = [d for d in days if d["check_in_at"] or d["status"] not in ("holiday", "day_off")]
    return {
        "expected": sum(d["status"] != "on_leave" for d in days),
        "present": sum(bool(d["check_in_at"]) for d in days),
        "late": sum(d["status"] == "late" for d in days),
        "on_leave": sum(d["status"] == "on_leave" for d in days),
        "absent": sum(d["status"] == "absent" for d in days),
    }


# ── Checking in and out ─────────────────────────────────────────────────────


def lock(ctx: Ctx, employee: Employee) -> None:
    """Everything one person does to their attendance happens one after the other."""
    ctx.db.execute(select(Employee.id).where(Employee.id == employee.id).with_for_update())
    ctx.db.refresh(employee, ["status"])
    if employee.status != "active":
        raise forbidden("Your employee profile isn't active.")


def record_on(ctx: Ctx, employee: Employee, day: date) -> AttendanceRecord | None:
    return ctx.db.scalar(
        select(AttendanceRecord)
        .where(AttendanceRecord.employee_id == employee.id, AttendanceRecord.work_date == day)
        .execution_options(populate_existing=True)
    )


def next_action(ctx: Ctx, employee: Employee, now: datetime) -> tuple[str | None, str | None, AttendanceRecord | None]:
    """What this person's next check does today, or why nothing is left to do."""
    today = now.astimezone(ctx.tz).date()
    record = record_on(ctx, employee, today)
    if record:
        done = "You have already checked out today." if record.check_out_at else None
        return (None if done else "check_out"), done, record
    calendar = Calendar(ctx, today, today, [employee.id])
    if not calendar.schedule(today):
        return None, "No work schedule yet.", None
    if calendar.day(employee.id, today, None, now)["status"] == "on_leave":
        return None, "You are on approved leave today.", None
    return "check_in", None, None


def check(
    ctx: Ctx, employee: Employee, action: str, now: datetime, station: AttendanceStation | None = None
) -> AttendanceRecord:
    """Records `action` if it really is the next one. The caller holds the lock and commits."""
    expected, reason, record = next_action(ctx, employee, now)
    if expected is None:
        raise conflict(reason, "attendance_closed")
    if action != expected:
        # The phone showed something else than what would happen now: change nothing.
        if expected == "check_out":
            raise conflict("You have already checked in today. Nothing was changed.", "already_checked_in")
        raise conflict("Check in first.", "not_checked_in")
    if action == "check_in":
        record = AttendanceRecord(
            workspace_id=ctx.workspace_id,
            employee_id=employee.id,
            work_date=now.astimezone(ctx.tz).date(),
            check_in_at=now,
            check_in_station_id=station.id if station else None,
        )
        ctx.db.add(record)
    else:
        if station and now - record.check_in_at < MIN_STAY:
            raise conflict("You checked in a moment ago. Nothing was changed.", "too_soon")
        record.check_out_at = now
        record.check_out_station_id = station.id if station else None
    ctx.db.flush()
    announce(ctx, employee, action, record, now)
    return record


def announce(ctx: Ctx, employee: Employee, action: str, record: AttendanceRecord, now: datetime) -> None:
    """Tells Telegram, if the workspace wants that."""
    if not on(ctx.db, ctx.workspace):
        return
    day = record.work_date
    result = Calendar(ctx, day, day, [employee.id]).day(employee.id, day, record, now)
    values = {"employee": employee.name, "date": str(day), "time": f"{now.astimezone(ctx.tz):%H:%M}"}
    came = action == "check_in"
    publish(ctx.db, ctx.workspace, f"attendance.{action}", str(record.id), values)
    minutes_off = result["late_minutes" if came else "early_minutes"]
    if minutes_off:
        event = "attendance.late" if came else "attendance.early"
        publish(ctx.db, ctx.workspace, event, str(record.id), {**values, "minutes": minutes_off})


def check_position(
    rules: AttendanceSettings,
    station: AttendanceStation,
    latitude: float | None,
    longitude: float | None,
    accuracy: float | None,
) -> int | None:
    """Metres to the office, or an error. Returns None when the location check is off."""
    if not rules.gps_required:
        return None
    place = station if rules.multiple_locations else rules
    if place.latitude is None:
        raise conflict("This station has no position yet. Ask an administrator.", "station_position_missing")
    if latitude is None or longitude is None or accuracy is None:
        raise ApiError(422, "location_required", "Allow location access to check in here.")
    radius = place.radius_m or rules.radius_m
    if accuracy > max(radius, 100):
        raise ApiError(
            422,
            "location_inaccurate",
            "Your location isn't accurate enough. Go near a window or outside and try again.",
        )
    distance = round(metres(place.latitude, place.longitude, latitude, longitude))
    if distance > radius:
        raise ApiError(403, "outside_area", "You are too far from the office to check in or out.")
    return distance
