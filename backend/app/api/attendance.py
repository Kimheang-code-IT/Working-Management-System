import time
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import AwareDatetime
from sqlalchemy import func, or_, select

from app.core.api import In, Out, Page, Pages, changed, find, text
from app.core.db import Db
from app.core.deps import Ctx, allow
from app.core.errors import ApiError, conflict, forbidden, invalid, not_found
from app.models import (
    AttendanceCorrection,
    AttendanceRecord,
    AttendanceScan,
    AttendanceStation,
    Employee,
    Workspace,
)
from app.schemas import Action, AttendanceDay, AttendanceSettings, AttendanceSummary, Latitude, Longitude, Radius
from app.services import attendance as rules
from app.services import qr
from app.services.audit import audit

router = APIRouter(tags=["attendance"])

View = Annotated[Ctx, allow("attendance.view")]
Check = Annotated[Ctx, allow("attendance.create")]
Edit = Annotated[Ctx, allow("attendance.edit")]
Manage = Annotated[Ctx, allow("attendance.manage")]

SCANS_PER_MINUTE = 10
Day = date  # a field called "date" hides the type inside its own class


# ── Records ─────────────────────────────────────────────────────────────────


class Filters:
    def __init__(
        self,
        date_from: date | None = None,
        date_to: date | None = None,
        status: Annotated[str | None, Query(max_length=30)] = None,
        department_id: uuid.UUID | None = None,
        employee_id: uuid.UUID | None = None,
        q: Annotated[str | None, Query(max_length=100)] = None,
    ):
        self.date_from, self.date_to, self.status = date_from, date_to, status
        self.department_id, self.employee_id, self.q = department_id, employee_id, (q or "").strip()


def visible_days(ctx: Ctx, f: Filters, default_from: date | None = None) -> list[dict]:
    """The days this person may see. Used by the list, the report and its export, so they always agree."""
    today = ctx.today()
    start, end = f.date_from or default_from or today, f.date_to or today
    if end < start:
        raise invalid("date_to", "The end date can't be before the start date.")
    if (end - start).days > 366:
        raise invalid("date_to", "Choose a range of one year or less.")
    query = select(Employee).where(Employee.workspace_id == ctx.workspace_id).order_by(Employee.code)
    ids = ctx.employee_ids("attendance.view")
    if ids is not None:
        query = query.where(Employee.id.in_(ids))
    if f.department_id:
        query = query.where(Employee.department_id == f.department_id)
    if f.employee_id:
        query = query.where(Employee.id == f.employee_id)
    if f.q:
        query = query.where(
            or_(Employee.name.icontains(f.q, autoescape=True), Employee.code.icontains(f.q, autoescape=True))
        )
    end = min(end, today)
    if end < start:
        return []
    days = rules.days_of(ctx, list(ctx.db.scalars(query).unique()), start, end)
    return [d for d in days if not f.status or d["status"] == f.status]


def today_summary(ctx: Ctx) -> dict[str, int]:
    return rules.summary_of(visible_days(ctx, Filters()))


@router.get("/attendance", response_model=Page[AttendanceDay])
def list_attendance(ctx: View, paging: Pages, f: Annotated[Filters, Depends()]):
    return paging.slice(visible_days(ctx, f))


@router.get("/attendance/summary", response_model=AttendanceSummary)
def summary(ctx: View):
    can_record = rules.rules_of(ctx).allow_corrections and ctx.can("attendance.edit")
    return {**today_summary(ctx), "can_record": can_record}


class Hours(Out):
    start_time: str
    end_time: str


class QrState(Out):
    enabled: bool
    required: bool
    gps_required: bool


class Today(Out):
    day: AttendanceDay | None
    next_action: Action | None
    can_check_in: bool
    can_check_out: bool
    reason: str | None
    schedule: Hours | None
    qr: QrState


def day_of(ctx: Ctx, employee: Employee, day: date) -> dict:
    return rules.days_of(ctx, [employee], day, day)[0]


@router.get("/attendance/today", response_model=Today)
def today(ctx: View):
    now, day = datetime.now(UTC), ctx.today()
    settings = rules.rules_of(ctx)
    calendar = rules.Calendar(ctx, day, day, [])
    schedule = calendar.schedule(day)
    out = {
        "day": None,
        "next_action": None,
        "can_check_in": False,
        "can_check_out": False,
        "reason": "Your account isn't linked to an employee profile.",
        "schedule": schedule
        and {"start_time": f"{schedule.start_time:%H:%M}", "end_time": f"{schedule.end_time:%H:%M}"},
        "qr": {
            "enabled": settings.qr_enabled,
            "required": settings.qr_required,
            "gps_required": settings.qr_enabled and settings.gps_required,
        },
    }
    employee = ctx.employee
    if not employee:
        return out
    if employee.status != "active":
        return {**out, "reason": "Your employee profile isn't active."}
    action, reason, record = rules.next_action(ctx, employee, now)
    if not ctx.can("attendance.create"):
        action = None
    if record:
        reason = None  # the recorded times say it all
    by_button = not settings.qr_required
    return {
        **out,
        "day": next(iter(rules.days_of(ctx, [employee], day, day, now)), None),
        "next_action": action,
        "can_check_in": by_button and action == "check_in",
        "can_check_out": by_button and action == "check_out",
        "reason": reason or (None if record else calendar.holidays.get(day)),
    }


def check_by_button(ctx: Ctx, action: str) -> dict:
    employee = ctx.need_employee()
    if rules.rules_of(ctx).qr_required:
        raise ApiError(403, "qr_required", "Scan the attendance QR code to check in or out.")
    rules.lock(ctx, employee)
    record = rules.check(ctx, employee, action, datetime.now(UTC))
    ctx.db.commit()
    return day_of(ctx, employee, record.work_date)


@router.post("/attendance/check-in", response_model=AttendanceDay)
def check_in(ctx: Check):
    return check_by_button(ctx, "check_in")


@router.post("/attendance/check-out", response_model=AttendanceDay)
def check_out(ctx: Check):
    return check_by_button(ctx, "check_out")


# ── Scanning ────────────────────────────────────────────────────────────────


class Scan(In):
    code: text(300)
    # What the phone told the person would happen. Never decides anything: a difference is refused.
    action: Action
    request_id: uuid.UUID
    latitude: Latitude | None = None
    longitude: Longitude | None = None
    accuracy: Annotated[float, Query(ge=0, le=100_000)] | None = None


class ScanResult(Out):
    action: Action
    station: str
    day: AttendanceDay


def station_for(ctx: Ctx, settings: AttendanceSettings, code: qr.Code) -> AttendanceStation:
    """The station a code belongs to, if it may be used now."""
    station = ctx.db.scalar(
        select(AttendanceStation).where(
            AttendanceStation.id == code.station_id, AttendanceStation.workspace_id == ctx.workspace_id
        )
    )
    if code.workspace_id != ctx.workspace_id or station is None or code.kind == qr.DISPLAY:
        raise ApiError(422, "qr_invalid", "This isn't an attendance QR code.")
    return station


def check_code(settings: AttendanceSettings, code: qr.Code, station: AttendanceStation) -> None:
    if station.revoked_at or code.version != station.key_version:
        raise ApiError(403, "qr_revoked", "This QR code is no longer valid. Ask an administrator.")
    if not station.is_enabled:
        raise ApiError(403, "station_disabled", "This station is turned off. Ask an administrator.")
    if code.kind != (qr.DYNAMIC if settings.qr_mode == "dynamic" else qr.STATIC):
        raise ApiError(403, "qr_wrong_mode", "This kind of QR code isn't used any more. Ask an administrator.")
    if qr.expired(code):
        raise ApiError(422, "qr_expired", "This QR code has expired. Scan the new one on the screen.")


@router.post("/attendance/scan", response_model=ScanResult)
def scan(body: Scan, ctx: Check):
    employee = ctx.need_employee()
    db = ctx.db
    rules.lock(ctx, employee)
    now = datetime.now(UTC)

    # The same scan sent again, for example because its answer was lost.
    done = db.scalar(
        select(AttendanceScan).where(
            AttendanceScan.employee_id == employee.id,
            AttendanceScan.request_id == body.request_id,
            AttendanceScan.result == "accepted",
        )
    )
    if done:
        station = db.get(AttendanceStation, done.station_id)
        day = done.created_at.astimezone(ctx.tz).date()
        return {"action": done.action, "station": station.name, "day": day_of(ctx, employee, day)}

    recent = select(func.count()).where(
        AttendanceScan.employee_id == employee.id, AttendanceScan.created_at > now - timedelta(minutes=1)
    )
    if (db.scalar(recent) or 0) >= SCANS_PER_MINUTE:
        raise ApiError(429, "too_many_requests", "Too many scans. Wait a minute and try again.")

    log = AttendanceScan(
        workspace_id=ctx.workspace_id,
        employee_id=employee.id,
        request_id=body.request_id,
        action=body.action,
        result="accepted",
        accuracy_m=None if body.accuracy is None else round(body.accuracy),
        ip=ctx.ip,
        created_at=now,
    )
    try:
        settings = rules.rules_of(ctx)
        if not settings.qr_enabled:
            raise ApiError(403, "qr_disabled", "QR attendance is turned off.")
        code = qr.read(body.code)
        station = station_for(ctx, settings, code)
        log.station_id = station.id
        check_code(settings, code, station)
        log.distance_m = rules.check_position(settings, station, body.latitude, body.longitude, body.accuracy)
        record = rules.check(ctx, employee, body.action, now, station)
    except ApiError as error:
        # Refused before anything was changed; only the attempt itself is kept.
        log.result = error.code[:30]
        db.add(log)
        db.commit()
        raise
    db.add(log)
    db.commit()
    return {"action": body.action, "station": station.name, "day": day_of(ctx, employee, record.work_date)}


# ── Corrections ─────────────────────────────────────────────────────────────


class Correction(In):
    employee_id: uuid.UUID | None = None
    date: Day | None = None
    check_in_at: AwareDatetime
    check_out_at: AwareDatetime | None = None
    reason: text(500)


def correct(ctx: Ctx, body: Correction, record_id: uuid.UUID | None) -> dict:
    if not rules.rules_of(ctx).allow_corrections:
        raise forbidden("Corrections are turned off in the attendance settings.")
    record = find(ctx, AttendanceRecord, record_id, "Attendance record") if record_id else None
    if not record and not body.employee_id:
        raise invalid("employee_id", "Choose an employee.")
    employee = find(ctx, Employee, record.employee_id if record else body.employee_id, "Employee")
    if not ctx.covers("attendance.edit", employee.id):
        raise not_found("Attendance record")
    if ctx.employee and employee.id == ctx.employee.id:
        raise forbidden("You can't correct your own attendance.")
    ctx.db.execute(select(Employee.id).where(Employee.id == employee.id).with_for_update())
    if record:
        ctx.db.refresh(record)
    now, today = datetime.now(UTC), ctx.today()
    day = record.work_date if record else body.date
    if not day:
        raise invalid("date", "Date is required.")
    if day > today:
        raise invalid("date", "The date can't be in the future.")
    if not record:
        if rules.record_on(ctx, employee, day):
            raise conflict("This employee already has a record for that day.")
        if not rules.employed_on(employee, day):
            raise invalid("date", "The employee wasn't employed on that day.")
    came, left = body.check_in_at.astimezone(UTC), body.check_out_at and body.check_out_at.astimezone(UTC)
    if came.astimezone(ctx.tz).date() != day:
        raise invalid("check_in_at", "Check-in must be on the same day.")
    if left and (left <= came or left.astimezone(ctx.tz).date() != day):
        raise invalid("check_out_at", "Check-out must be later on the same day.")
    if (left or came) > now:
        raise invalid("check_out_at" if left else "check_in_at", "Times can't be in the future.")
    old = (record.check_in_at, record.check_out_at) if record else (None, None)
    if record:
        changes = changed(record, {"check_in_at": came, "check_out_at": left})
    else:
        record = AttendanceRecord(
            workspace_id=ctx.workspace_id, employee_id=employee.id, work_date=day, check_in_at=came, check_out_at=left
        )
        ctx.db.add(record)
        changes = {"check_in_at": [None, str(came)], "check_out_at": [None, str(left) if left else None]}
    ctx.db.flush()
    ctx.db.add(
        AttendanceCorrection(
            record_id=record.id,
            old_check_in_at=old[0],
            old_check_out_at=old[1],
            new_check_in_at=came,
            new_check_out_at=left,
            reason=body.reason,
            corrected_by=ctx.user.id,
        )
    )
    audit(ctx, "correct", "attendance", record, f"{employee.name}, {day}", changes, body.reason)
    ctx.db.commit()
    return day_of(ctx, employee, day)


@router.post("/attendance", response_model=AttendanceDay)
def record_missed_day(body: Correction, ctx: Edit):
    return correct(ctx, body, None)


@router.post("/attendance/{id}/correct", response_model=AttendanceDay)
def correct_day(id: uuid.UUID, body: Correction, ctx: Edit):
    return correct(ctx, body, id)


class CorrectionOut(Out):
    id: uuid.UUID
    old_check_in_at: datetime | None
    old_check_out_at: datetime | None
    new_check_in_at: datetime
    new_check_out_at: datetime | None
    reason: str
    corrected_by: str
    created_at: datetime


@router.get("/attendance/{id}/corrections", response_model=list[CorrectionOut])
def corrections(id: uuid.UUID, ctx: View):
    record = find(ctx, AttendanceRecord, id, "Attendance record")
    if not ctx.covers("attendance.view", record.employee_id):
        raise not_found("Attendance record")
    rows = ctx.db.scalars(
        select(AttendanceCorrection)
        .where(AttendanceCorrection.record_id == id)
        .order_by(AttendanceCorrection.created_at.desc())
    )
    return [
        {
            **{k: getattr(c, k) for k in CorrectionOut.model_fields if k != "corrected_by"},
            "corrected_by": c.corrector.name if c.corrector else "Former user",
        }
        for c in rows
    ]


# ── Stations ────────────────────────────────────────────────────────────────


class StationIn(In):
    name: text(80) | None = None
    latitude: Latitude | None = None
    longitude: Longitude | None = None
    radius_m: Radius | None = None
    is_enabled: bool | None = None


class StationOut(Out):
    id: uuid.UUID
    name: str
    status: Literal["enabled", "disabled", "revoked"]
    latitude: float | None
    longitude: float | None
    radius_m: int | None
    last_scan_at: datetime | None
    created_at: datetime


def station_out(station: AttendanceStation, last_scan: datetime | None = None) -> dict:
    status = "revoked" if station.revoked_at else "enabled" if station.is_enabled else "disabled"
    fields = ("id", "name", "latitude", "longitude", "radius_m", "created_at")
    return {**{k: getattr(station, k) for k in fields}, "status": status, "last_scan_at": last_scan}


def live_station(ctx: Ctx, id: uuid.UUID) -> AttendanceStation:
    station = find(ctx, AttendanceStation, id, "Station", lock=True)
    if station.revoked_at:
        raise conflict("This station was revoked. Create a new one instead.")
    return station


def save_station(ctx: Ctx, station: AttendanceStation, body: StationIn) -> dict:
    values = body.model_dump(exclude_unset=True)
    for key in ("name", "is_enabled"):
        if key in values and values[key] is None:
            raise invalid(key, "This field is required.")
    changes = changed(station, values)
    if (station.latitude is None) != (station.longitude is None):
        raise invalid("longitude", "Enter both the latitude and the longitude.")
    settings = rules.rules_of(ctx)
    if settings.gps_required and settings.multiple_locations and station.latitude is None:
        raise invalid("latitude", "The location check is on, so this station needs a position.")
    return changes


@router.get("/attendance-stations", response_model=list[StationOut])
def list_stations(ctx: Manage):
    last = (
        select(AttendanceScan.station_id, func.max(AttendanceScan.created_at).label("at"))
        .where(AttendanceScan.workspace_id == ctx.workspace_id, AttendanceScan.result == "accepted")
        .group_by(AttendanceScan.station_id)
        .subquery()
    )
    rows = ctx.db.execute(
        select(AttendanceStation, last.c.at)
        .outerjoin(last, last.c.station_id == AttendanceStation.id)
        .where(AttendanceStation.workspace_id == ctx.workspace_id)
        .order_by(AttendanceStation.revoked_at.is_not(None), func.lower(AttendanceStation.name))
    )
    return [station_out(station, at) for station, at in rows]


@router.post("/attendance-stations", response_model=StationOut, status_code=201)
def create_station(body: StationIn, ctx: Manage):
    if not body.name:
        raise invalid("name", "Name is required.")
    station = AttendanceStation(id=uuid.uuid4(), workspace_id=ctx.workspace_id, is_enabled=True, key_version=1)
    save_station(ctx, station, body)
    ctx.db.add(station)
    ctx.db.flush()
    audit(ctx, "create", "station", station, station.name)
    ctx.db.commit()
    return station_out(station)


@router.patch("/attendance-stations/{id}", response_model=StationOut)
def update_station(id: uuid.UUID, body: StationIn, ctx: Manage):
    station = live_station(ctx, id)
    changes = save_station(ctx, station, body)
    if changes:
        audit(ctx, "update", "station", station, station.name, changes)
    ctx.db.commit()
    return station_out(station)


@router.post("/attendance-stations/{id}/revoke", response_model=StationOut)
def revoke_station(id: uuid.UUID, ctx: Manage):
    station = live_station(ctx, id)
    station.revoked_at, station.is_enabled = datetime.now(UTC), False
    audit(ctx, "revoke", "station", station, station.name)
    ctx.db.commit()
    return station_out(station)


@router.post("/attendance-stations/{id}/renew", response_model=StationOut)
def renew_station(id: uuid.UUID, ctx: Manage):
    """Makes every code and screen link given out so far invalid."""
    station = live_station(ctx, id)
    station.key_version += 1
    audit(ctx, "renew", "station", station, station.name)
    ctx.db.commit()
    return station_out(station)


@router.get("/attendance-stations/{id}/display-key")
def display_key(id: uuid.UUID, ctx: Manage) -> dict[str, str]:
    """Opens this station's QR screen without signing in, so no account stays open on an office television."""
    station = live_station(ctx, id)
    return {"key": qr.issue(station, qr.DISPLAY)}


class DisplayIn(In):
    key: text(300)


class DisplayOut(Out):
    workspace: str
    station: str
    mode: Literal["static", "dynamic"]
    code: str
    expires_at: datetime | None
    refresh_seconds: int | None


@router.post("/attendance/display", response_model=DisplayOut)
def display(body: DisplayIn, db: Db):
    """The current QR code of one station. The key is the permission; it opens nothing else."""
    key = qr.read(body.key)
    station = db.get(AttendanceStation, key.station_id)
    ended = ApiError(403, "display_ended", "This link is no longer valid. Open the screen again from QR stations.")
    if key.kind != qr.DISPLAY or not station or station.revoked_at or key.version != station.key_version:
        raise ended
    workspace = db.get(Workspace, station.workspace_id)
    settings = AttendanceSettings(**(workspace.settings.attendance or {}))
    if not workspace.settings.modules.get("attendance", True) or not settings.qr_enabled:
        raise ApiError(403, "qr_disabled", "QR attendance is turned off.")
    if not station.is_enabled:
        raise ApiError(403, "station_disabled", "This station is turned off. Ask an administrator.")
    dynamic = settings.qr_mode == "dynamic"
    expires = int(time.time()) + settings.qr_interval_seconds
    return {
        "workspace": workspace.name,
        "station": station.name,
        "mode": settings.qr_mode,
        "code": qr.issue(station, qr.DYNAMIC, expires) if dynamic else qr.issue(station, qr.STATIC),
        "expires_at": datetime.fromtimestamp(expires, UTC) if dynamic else None,
        # Early, so a code on the screen always has time left for the phone.
        "refresh_seconds": settings.qr_interval_seconds * 2 // 3 if dynamic else None,
    }
