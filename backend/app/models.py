"""Database schema. Every business record carries workspace_id; deletion behaviour is explicit on each foreign key.

RESTRICT keeps history (an employee with attendance can't be deleted), CASCADE is only used for rows that have no
meaning without their parent, SET NULL for optional references.
"""

import uuid
from datetime import date, datetime, time
from decimal import Decimal

from sqlalchemy import (
    ARRAY,
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    Numeric,
    String,
    Text,
    Time,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(table_name)s_%(column_0_N_name)s",
            "uq": "uq_%(table_name)s_%(column_0_N_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "fk": "fk_%(table_name)s_%(column_0_N_name)s",
            "pk": "pk_%(table_name)s",
        }
    )
    type_annotation_map = {datetime: DateTime(timezone=True), dict: JSONB, list: JSONB}


def fk(target: str, ondelete: str = "RESTRICT", **kw):
    return mapped_column(ForeignKey(target, ondelete=ondelete), **kw)


def one_of(column: str, values: tuple[str, ...], name: str | None = None) -> CheckConstraint:
    return CheckConstraint(f"{column} IN ({', '.join(repr(v) for v in values)})", name=name or column)


class Id:
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)


class Stamps:
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class Scoped(Id, Stamps):
    workspace_id: Mapped[uuid.UUID] = fk("workspaces.id", "CASCADE", index=True)


# ── Workspace, accounts and access ──────────────────────────────────────────

MODULES = ("projects", "attendance", "requests", "documents", "meetings", "reports")
NOTIFICATION_TYPES = (
    "task_assigned",
    "request_submitted",
    "request_decided",
    "document_shared",
    "meeting_scheduled",
    "meeting_reminder",
    "missing_checkout",
)


# How attendance is taken. Checked by app.schemas.AttendanceSettings before it is stored.
ATTENDANCE_DEFAULTS = {
    "qr_enabled": False,
    "qr_required": False,
    "qr_mode": "dynamic",
    "qr_interval_seconds": 30,
    "gps_required": False,
    "multiple_locations": False,
    "latitude": None,
    "longitude": None,
    "radius_m": 150,
    "allow_corrections": True,
}


class Workspace(Id, Stamps, Base):
    __tablename__ = "workspaces"
    name: Mapped[str] = mapped_column(String(80))
    slug: Mapped[str] = mapped_column(String(60), unique=True)
    logo_url: Mapped[str | None] = mapped_column(Text)  # small data URL, validated on write
    settings: Mapped["WorkspaceSettings"] = relationship(back_populates="workspace", lazy="joined")


class WorkspaceSettings(Stamps, Base):
    __tablename__ = "workspace_settings"
    workspace_id: Mapped[uuid.UUID] = fk("workspaces.id", "CASCADE", primary_key=True)
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Phnom_Penh")
    locale: Mapped[str] = mapped_column(String(5), default="en")
    modules: Mapped[dict] = mapped_column(default=lambda: dict.fromkeys(MODULES, True))
    notifications: Mapped[dict] = mapped_column(default=lambda: dict.fromkeys(NOTIFICATION_TYPES, True))
    attendance: Mapped[dict] = mapped_column(default=lambda: dict(ATTENDANCE_DEFAULTS))
    workspace: Mapped[Workspace] = relationship(back_populates="settings")
    __table_args__ = (one_of("locale", ("en", "km")),)


class User(Id, Stamps, Base):
    __tablename__ = "users"
    email: Mapped[str] = mapped_column(String(254))
    name: Mapped[str] = mapped_column(String(80))
    password_hash: Mapped[str] = mapped_column(Text)
    phone: Mapped[str | None] = mapped_column(String(30))
    avatar_url: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    must_change_password: Mapped[bool] = mapped_column(Boolean, default=False)
    # May back up and restore the whole server, across workspaces. Only granted on the server itself.
    is_system_admin: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    preferences: Mapped[dict] = mapped_column(default=dict)
    last_login_at: Mapped[datetime | None]
    __table_args__ = (Index("uq_users_email_lower", text("lower(email)"), unique=True),)


class Session(Id, Base):
    __tablename__ = "sessions"
    user_id: Mapped[uuid.UUID] = fk("users.id", "CASCADE", index=True)
    workspace_id: Mapped[uuid.UUID] = fk("workspaces.id", "CASCADE")
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    user_agent: Mapped[str | None] = mapped_column(String(300))
    ip: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    last_seen_at: Mapped[datetime] = mapped_column(server_default=func.now())
    expires_at: Mapped[datetime]
    revoked_at: Mapped[datetime | None]


class LoginAttempt(Base):
    """Failed sign-ins, for rate limiting. Old rows are removed as new ones arrive."""

    __tablename__ = "login_attempts"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    key: Mapped[str] = mapped_column(String(320))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    __table_args__ = (Index(None, "key", "created_at"),)


class Membership(Scoped, Base):
    __tablename__ = "workspace_memberships"
    user_id: Mapped[uuid.UUID] = fk("users.id", "CASCADE", index=True)
    status: Mapped[str] = mapped_column(String(20), default="active")
    user: Mapped[User] = relationship(lazy="joined")
    roles: Mapped[list["Role"]] = relationship(secondary="membership_roles", lazy="selectin", order_by="Role.name")
    __table_args__ = (UniqueConstraint("workspace_id", "user_id"), one_of("status", ("active", "disabled")))


class Role(Scoped, Base):
    __tablename__ = "roles"
    key: Mapped[str | None] = mapped_column(String(20))  # admin / manager / employee; null for custom roles
    name: Mapped[str] = mapped_column(String(60))
    description: Mapped[str | None] = mapped_column(String(300))
    permissions: Mapped[list["RolePermission"]] = relationship(lazy="selectin", cascade="all, delete-orphan")
    __table_args__ = (
        Index("uq_roles_workspace_name", "workspace_id", text("lower(name)"), unique=True),
        UniqueConstraint("workspace_id", "key"),
    )


class Permission(Base):
    __tablename__ = "permissions"
    code: Mapped[str] = mapped_column(String(40), primary_key=True)
    module: Mapped[str] = mapped_column(String(20))
    action: Mapped[str] = mapped_column(String(20))
    description: Mapped[str] = mapped_column(String(200))
    scoped: Mapped[bool] = mapped_column(Boolean, default=False)


class RolePermission(Base):
    __tablename__ = "role_permissions"
    role_id: Mapped[uuid.UUID] = fk("roles.id", "CASCADE", primary_key=True)
    permission_code: Mapped[str] = fk("permissions.code", "CASCADE", primary_key=True)
    scope: Mapped[str] = mapped_column(String(10), default="all")
    __table_args__ = (one_of("scope", ("all", "team", "own")),)


class MembershipRole(Base):
    __tablename__ = "membership_roles"
    membership_id: Mapped[uuid.UUID] = fk("workspace_memberships.id", "CASCADE", primary_key=True)
    role_id: Mapped[uuid.UUID] = fk("roles.id", "RESTRICT", primary_key=True, index=True)


# ── People ──────────────────────────────────────────────────────────────────


class Department(Scoped, Base):
    __tablename__ = "departments"
    name: Mapped[str] = mapped_column(String(80))
    description: Mapped[str | None] = mapped_column(String(300))
    head_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("employees.id", ondelete="SET NULL", use_alter=True, name="fk_departments_head_id")
    )
    head: Mapped["Employee | None"] = relationship(foreign_keys=[head_id], post_update=True)
    __table_args__ = (Index("uq_departments_workspace_name", "workspace_id", text("lower(name)"), unique=True),)


class Position(Scoped, Base):
    __tablename__ = "positions"
    name: Mapped[str] = mapped_column(String(80))
    description: Mapped[str | None] = mapped_column(String(300))
    __table_args__ = (Index("uq_positions_workspace_name", "workspace_id", text("lower(name)"), unique=True),)


class Employee(Scoped, Base):
    __tablename__ = "employees"
    code: Mapped[str] = mapped_column(String(30))
    name: Mapped[str] = mapped_column(String(80))
    name_local: Mapped[str | None] = mapped_column(String(80))
    email: Mapped[str | None] = mapped_column(String(254))
    phone: Mapped[str | None] = mapped_column(String(30))
    department_id: Mapped[uuid.UUID | None] = fk("departments.id", "RESTRICT", index=True)
    position_id: Mapped[uuid.UUID | None] = fk("positions.id", "RESTRICT", index=True)
    manager_id: Mapped[uuid.UUID | None] = fk("employees.id", "SET NULL", index=True)
    user_id: Mapped[uuid.UUID | None] = fk("users.id", "SET NULL", index=True)
    hire_date: Mapped[date]
    end_date: Mapped[date | None]
    status: Mapped[str] = mapped_column(String(20), default="active")
    notes: Mapped[str | None] = mapped_column(Text)
    department: Mapped[Department | None] = relationship(foreign_keys=[department_id], lazy="joined")
    position: Mapped[Position | None] = relationship(lazy="joined")
    manager: Mapped["Employee | None"] = relationship(remote_side="Employee.id", lazy="select")
    user: Mapped[User | None] = relationship(lazy="select")
    __table_args__ = (
        Index("uq_employees_workspace_code", "workspace_id", text("lower(code)"), unique=True),
        UniqueConstraint("workspace_id", "user_id"),
        Index(None, "workspace_id", "status"),
        one_of("status", ("active", "inactive", "resigned")),
        CheckConstraint("end_date IS NULL OR end_date >= hire_date", name="dates"),
        CheckConstraint("manager_id IS NULL OR manager_id <> id", name="not_own_manager"),
    )


class WorkSchedule(Scoped, Base):
    """The company working hours from `effective_from` on. A change adds a row, so past days keep their old hours."""

    __tablename__ = "work_schedules"
    effective_from: Mapped[date]
    start_time: Mapped[time] = mapped_column(Time)
    end_time: Mapped[time] = mapped_column(Time)
    break_start: Mapped[time | None] = mapped_column(Time)
    break_end: Mapped[time | None] = mapped_column(Time)
    work_days: Mapped[list[int]] = mapped_column(ARRAY(Integer))  # ISO weekday, 1 = Monday
    grace_minutes: Mapped[int] = mapped_column(Integer, default=0)
    __table_args__ = (
        UniqueConstraint("workspace_id", "effective_from"),
        CheckConstraint("end_time > start_time", name="hours"),
        CheckConstraint(
            "(break_start IS NULL AND break_end IS NULL) OR "
            "(break_start > start_time AND break_end > break_start AND break_end < end_time)",
            name="break",
        ),
        CheckConstraint("grace_minutes BETWEEN 0 AND 120", name="grace"),
    )


class Holiday(Scoped, Base):
    __tablename__ = "holidays"
    date: Mapped[date]
    name: Mapped[str] = mapped_column(String(120))
    __table_args__ = (UniqueConstraint("workspace_id", "date"),)


# ── Projects and tasks ──────────────────────────────────────────────────────

PROJECT_STATUSES = ("planning", "active", "on_hold", "completed", "cancelled")
TASK_STATUSES = ("todo", "in_progress", "in_review", "done", "cancelled")
PRIORITIES = ("low", "medium", "high", "urgent")


class Project(Scoped, Base):
    __tablename__ = "projects"
    code: Mapped[str] = mapped_column(String(20))
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(Text)
    manager_id: Mapped[uuid.UUID] = fk("employees.id", "RESTRICT", index=True)
    status: Mapped[str] = mapped_column(String(20), default="planning")
    priority: Mapped[str] = mapped_column(String(10), default="medium")
    start_date: Mapped[date | None]
    due_date: Mapped[date | None]
    completed_at: Mapped[datetime | None]
    archived_at: Mapped[datetime | None]
    last_task_number: Mapped[int] = mapped_column(Integer, default=0)
    manager: Mapped[Employee] = relationship(lazy="joined")
    members: Mapped[list[Employee]] = relationship(secondary="project_members", order_by="Employee.name")
    __table_args__ = (
        Index("uq_projects_workspace_code", "workspace_id", text("lower(code)"), unique=True),
        Index(None, "workspace_id", "status"),
        Index(None, "workspace_id", "due_date"),
        one_of("status", PROJECT_STATUSES),
        one_of("priority", PRIORITIES),
        CheckConstraint("due_date IS NULL OR start_date IS NULL OR due_date >= start_date", name="dates"),
    )


class ProjectMember(Base):
    __tablename__ = "project_members"
    project_id: Mapped[uuid.UUID] = fk("projects.id", "CASCADE", primary_key=True)
    employee_id: Mapped[uuid.UUID] = fk("employees.id", "RESTRICT", primary_key=True, index=True)


class Task(Scoped, Base):
    __tablename__ = "tasks"
    project_id: Mapped[uuid.UUID] = fk("projects.id", "CASCADE", index=True)
    number: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    assignee_id: Mapped[uuid.UUID | None] = fk("employees.id", "RESTRICT", index=True)
    status: Mapped[str] = mapped_column(String(20), default="todo")
    priority: Mapped[str] = mapped_column(String(10), default="medium")
    due_date: Mapped[date | None]
    completed_at: Mapped[datetime | None]
    created_by: Mapped[uuid.UUID | None] = fk("users.id", "SET NULL")
    project: Mapped[Project] = relationship(lazy="joined")
    assignee: Mapped[Employee | None] = relationship(lazy="joined")
    __table_args__ = (
        UniqueConstraint("project_id", "number"),
        Index(None, "workspace_id", "status"),
        Index(None, "workspace_id", "due_date"),
        one_of("status", TASK_STATUSES),
        one_of("priority", PRIORITIES),
    )


# ── Attendance, leave and permission ────────────────────────────────────────


class AttendanceStation(Scoped, Base):
    """A place with an attendance QR code. Never deleted, only revoked, so past records keep their place.

    No secret is stored: codes are signed with the server's key over the station and `key_version`. Raising the version
    makes every earlier code, printed or on a screen, invalid.
    """

    __tablename__ = "attendance_stations"
    name: Mapped[str] = mapped_column(String(80))
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    radius_m: Mapped[int | None] = mapped_column(Integer)
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    revoked_at: Mapped[datetime | None]
    key_version: Mapped[int] = mapped_column(Integer, default=1)
    __table_args__ = (
        Index(
            "uq_attendance_stations_workspace_name",
            "workspace_id",
            text("lower(name)"),
            unique=True,
            postgresql_where=text("revoked_at IS NULL"),
        ),
        CheckConstraint("num_nonnulls(latitude, longitude) <> 1", name="position"),
        CheckConstraint("latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180", name="range"),
        CheckConstraint("radius_m BETWEEN 20 AND 5000", name="radius"),
    )


class AttendanceRecord(Scoped, Base):
    """One row per employee and work day. Only what happened is stored: lateness and hours are worked out from the
    schedule of that day (schedules are never edited, a change adds a row) and the approved requests."""

    __tablename__ = "attendance_records"
    employee_id: Mapped[uuid.UUID] = fk("employees.id", "RESTRICT")
    work_date: Mapped[date]
    check_in_at: Mapped[datetime]
    check_out_at: Mapped[datetime | None]
    check_in_station_id: Mapped[uuid.UUID | None] = fk("attendance_stations.id", "RESTRICT")
    check_out_station_id: Mapped[uuid.UUID | None] = fk("attendance_stations.id", "RESTRICT")
    __table_args__ = (
        UniqueConstraint("employee_id", "work_date"),
        Index(None, "workspace_id", "work_date"),
        CheckConstraint("check_out_at IS NULL OR check_out_at > check_in_at", name="times"),
    )


class AttendanceScan(Id, Base):
    """Every QR scan, also refused ones. Keeps the distance to the office, not where the person was."""

    __tablename__ = "attendance_scans"
    workspace_id: Mapped[uuid.UUID] = fk("workspaces.id", "CASCADE")
    employee_id: Mapped[uuid.UUID] = fk("employees.id", "RESTRICT")
    station_id: Mapped[uuid.UUID | None] = fk("attendance_stations.id", "RESTRICT", index=True)
    # Chosen by the phone for one scan, so sending it again after a lost answer changes nothing.
    request_id: Mapped[uuid.UUID]
    action: Mapped[str] = mapped_column(String(10))
    result: Mapped[str] = mapped_column(String(30))  # "accepted" or the error code
    distance_m: Mapped[int | None] = mapped_column(Integer)
    accuracy_m: Mapped[int | None] = mapped_column(Integer)
    ip: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    __table_args__ = (
        Index(None, "employee_id", "created_at"),
        Index(None, "workspace_id", "created_at"),
        Index(
            "uq_attendance_scans_accepted",
            "employee_id",
            "request_id",
            unique=True,
            postgresql_where=text("result = 'accepted'"),
        ),
        one_of("action", ("check_in", "check_out")),
    )


class AttendanceCorrection(Id, Base):
    __tablename__ = "attendance_corrections"
    record_id: Mapped[uuid.UUID] = fk("attendance_records.id", "CASCADE", index=True)
    old_check_in_at: Mapped[datetime | None]
    old_check_out_at: Mapped[datetime | None]
    new_check_in_at: Mapped[datetime]
    new_check_out_at: Mapped[datetime | None]
    reason: Mapped[str] = mapped_column(String(500))
    corrected_by: Mapped[uuid.UUID | None] = fk("users.id", "SET NULL")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    corrector: Mapped[User | None] = relationship(lazy="joined")


class LeaveType(Scoped, Base):
    __tablename__ = "leave_types"
    name: Mapped[str] = mapped_column(String(60))
    is_paid: Mapped[bool] = mapped_column(Boolean, default=True)
    track_balance: Mapped[bool] = mapped_column(Boolean, default=True)
    days_per_year: Mapped[Decimal] = mapped_column(Numeric(5, 1), default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    __table_args__ = (
        Index("uq_leave_types_workspace_name", "workspace_id", text("lower(name)"), unique=True),
        CheckConstraint("days_per_year >= 0", name="days"),
    )


class LeaveBalance(Scoped, Base):
    __tablename__ = "leave_balances"
    employee_id: Mapped[uuid.UUID] = fk("employees.id", "RESTRICT")
    leave_type_id: Mapped[uuid.UUID] = fk("leave_types.id", "RESTRICT")
    year: Mapped[int] = mapped_column(Integer)
    entitled: Mapped[Decimal] = mapped_column(Numeric(5, 1))
    used: Mapped[Decimal] = mapped_column(Numeric(5, 1), default=0)
    employee: Mapped[Employee] = relationship(lazy="joined")
    leave_type: Mapped[LeaveType] = relationship(lazy="joined")
    __table_args__ = (
        UniqueConstraint("employee_id", "leave_type_id", "year"),
        CheckConstraint("used >= 0 AND entitled >= 0", name="positive"),
        CheckConstraint("used <= entitled", name="not_overdrawn"),
    )


class EmployeeRequest(Scoped, Base):
    __tablename__ = "employee_requests"
    employee_id: Mapped[uuid.UUID] = fk("employees.id", "RESTRICT")
    kind: Mapped[str] = mapped_column(String(12))
    leave_type_id: Mapped[uuid.UUID | None] = fk("leave_types.id", "RESTRICT")
    start_date: Mapped[date]
    end_date: Mapped[date]
    day_part: Mapped[str] = mapped_column(String(12), default="full")
    permission_type: Mapped[str | None] = mapped_column(String(20))
    start_time: Mapped[time | None] = mapped_column(Time)
    end_time: Mapped[time | None] = mapped_column(Time)
    days: Mapped[Decimal] = mapped_column(Numeric(5, 1), default=0)
    reason: Mapped[str] = mapped_column(String(1000))
    status: Mapped[str] = mapped_column(String(12), default="pending")
    approver_id: Mapped[uuid.UUID | None] = fk("employees.id", "SET NULL")  # who it was assigned to
    decided_by: Mapped[uuid.UUID | None] = fk("users.id", "SET NULL")
    decided_at: Mapped[datetime | None]
    decision_note: Mapped[str | None] = mapped_column(String(500))
    employee: Mapped[Employee] = relationship(foreign_keys=[employee_id], lazy="joined")
    approver: Mapped[Employee | None] = relationship(foreign_keys=[approver_id], lazy="select")
    decider: Mapped[User | None] = relationship(lazy="select")
    leave_type: Mapped[LeaveType | None] = relationship(lazy="joined")
    __table_args__ = (
        Index(None, "employee_id", "start_date"),
        Index(None, "workspace_id", "status"),
        one_of("kind", ("leave", "permission")),
        one_of("day_part", ("full", "morning", "afternoon")),
        one_of("status", ("pending", "approved", "rejected", "cancelled")),
        CheckConstraint("end_date >= start_date", name="dates"),
        CheckConstraint(
            "(kind = 'leave' AND leave_type_id IS NOT NULL AND permission_type IS NULL) OR "
            "(kind = 'permission' AND leave_type_id IS NULL AND start_date = end_date AND end_time > start_time "
            "AND permission_type IN ('late_arrival', 'early_departure', 'temporary_absence'))",
            name="shape",
        ),
    )


class LeaveBalanceEntry(Id, Base):
    """Every change to a balance. A request can be deducted once and restored once."""

    __tablename__ = "leave_balance_entries"
    balance_id: Mapped[uuid.UUID] = fk("leave_balances.id", "CASCADE")
    request_id: Mapped[uuid.UUID | None] = fk("employee_requests.id", "RESTRICT", index=True)
    kind: Mapped[str] = mapped_column(String(12))
    days: Mapped[Decimal] = mapped_column(Numeric(5, 1))
    reason: Mapped[str | None] = mapped_column(String(300))
    created_by: Mapped[uuid.UUID | None] = fk("users.id", "SET NULL")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    __table_args__ = (
        UniqueConstraint("balance_id", "request_id", "kind"),
        one_of("kind", ("grant", "adjust", "deduct", "restore")),
    )


# ── Meetings ────────────────────────────────────────────────────────────────


class Meeting(Scoped, Base):
    __tablename__ = "meetings"
    title: Mapped[str] = mapped_column(String(160))
    organizer_id: Mapped[uuid.UUID] = fk("employees.id", "RESTRICT", index=True)
    project_id: Mapped[uuid.UUID | None] = fk("projects.id", "SET NULL", index=True)
    start_at: Mapped[datetime]
    end_at: Mapped[datetime]
    location: Mapped[str | None] = mapped_column(String(200))
    url: Mapped[str | None] = mapped_column(String(500))
    agenda: Mapped[str | None] = mapped_column(Text)
    minutes: Mapped[str | None] = mapped_column(Text)
    decisions: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(12), default="scheduled")
    organizer: Mapped[Employee] = relationship(lazy="joined")
    project: Mapped[Project | None] = relationship(lazy="joined")
    participants: Mapped[list[Employee]] = relationship(
        secondary="meeting_participants", lazy="selectin", order_by="Employee.name"
    )
    action_items: Mapped[list["ActionItem"]] = relationship(
        lazy="selectin", cascade="all, delete-orphan", order_by="ActionItem.created_at", back_populates="meeting"
    )
    __table_args__ = (
        Index(None, "workspace_id", "start_at"),
        one_of("status", ("scheduled", "completed", "cancelled")),
        CheckConstraint("end_at > start_at", name="times"),
    )


class MeetingParticipant(Base):
    __tablename__ = "meeting_participants"
    meeting_id: Mapped[uuid.UUID] = fk("meetings.id", "CASCADE", primary_key=True)
    employee_id: Mapped[uuid.UUID] = fk("employees.id", "RESTRICT", primary_key=True, index=True)


class ActionItem(Id, Stamps, Base):
    __tablename__ = "meeting_action_items"
    meeting_id: Mapped[uuid.UUID] = fk("meetings.id", "CASCADE", index=True)
    title: Mapped[str] = mapped_column(String(200))
    assignee_id: Mapped[uuid.UUID | None] = fk("employees.id", "RESTRICT")
    due_date: Mapped[date | None]
    is_done: Mapped[bool] = mapped_column(Boolean, default=False)
    # Set once by the conversion; unique so two clicks can never make two tasks.
    task_id: Mapped[uuid.UUID | None] = fk("tasks.id", "SET NULL", unique=True)
    meeting: Mapped[Meeting] = relationship(back_populates="action_items")
    assignee: Mapped[Employee | None] = relationship(lazy="joined")
    task: Mapped[Task | None] = relationship(lazy="joined")


# ── Documents ───────────────────────────────────────────────────────────────


class Folder(Scoped, Base):
    __tablename__ = "folders"
    name: Mapped[str] = mapped_column(String(200))
    parent_id: Mapped[uuid.UUID | None] = fk("folders.id", "RESTRICT", index=True)
    owner_id: Mapped[uuid.UUID] = fk("users.id", "RESTRICT", index=True)
    trashed_at: Mapped[datetime | None]
    # The item the user trashed; its contents carry the same id, so restoring brings back exactly that set.
    trash_root_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    owner: Mapped[User] = relationship(lazy="joined")
    __table_args__ = (
        Index(
            "uq_folders_sibling_name",
            "workspace_id",
            "owner_id",
            text("coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid)"),
            text("lower(name)"),
            unique=True,
            postgresql_where=text("trashed_at IS NULL"),
        ),
        CheckConstraint("parent_id IS NULL OR parent_id <> id", name="not_own_parent"),
    )


class Document(Scoped, Base):
    __tablename__ = "documents"
    name: Mapped[str] = mapped_column(String(200))
    folder_id: Mapped[uuid.UUID | None] = fk("folders.id", "RESTRICT", index=True)
    owner_id: Mapped[uuid.UUID] = fk("users.id", "RESTRICT", index=True)
    mime_type: Mapped[str] = mapped_column(String(120))
    size_bytes: Mapped[int] = mapped_column(BigInteger)
    sha256: Mapped[str] = mapped_column(String(64))
    storage_key: Mapped[str] = mapped_column(String(200), unique=True)
    trashed_at: Mapped[datetime | None]
    trash_root_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    owner: Mapped[User] = relationship(lazy="joined")
    __table_args__ = (Index(None, "workspace_id", "name"),)


class DocumentGrant(Id, Base):
    """Access given to a document, or to a folder and everything inside it."""

    __tablename__ = "document_grants"
    document_id: Mapped[uuid.UUID | None] = fk("documents.id", "CASCADE", index=True)
    folder_id: Mapped[uuid.UUID | None] = fk("folders.id", "CASCADE", index=True)
    user_id: Mapped[uuid.UUID | None] = fk("users.id", "CASCADE", index=True)
    department_id: Mapped[uuid.UUID | None] = fk("departments.id", "CASCADE", index=True)
    project_id: Mapped[uuid.UUID | None] = fk("projects.id", "CASCADE", index=True)
    workspace_id: Mapped[uuid.UUID | None] = fk("workspaces.id", "CASCADE", index=True)
    access: Mapped[str] = mapped_column(String(10), default="view")
    created_by: Mapped[uuid.UUID | None] = fk("users.id", "SET NULL")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    user: Mapped[User | None] = relationship(foreign_keys=[user_id], lazy="joined")
    department: Mapped[Department | None] = relationship(lazy="joined")
    project: Mapped[Project | None] = relationship(lazy="joined")
    __table_args__ = (
        CheckConstraint("num_nonnulls(document_id, folder_id) = 1", name="one_item"),
        CheckConstraint("num_nonnulls(user_id, department_id, project_id, workspace_id) = 1", name="one_subject"),
        one_of("access", ("view", "edit")),
        UniqueConstraint(
            "document_id",
            "folder_id",
            "user_id",
            "department_id",
            "project_id",
            "workspace_id",
            name="uq_document_grants_subject",
            postgresql_nulls_not_distinct=True,
        ),
    )


class DocumentLink(Id, Base):
    """A document attached to another record. Linking never gives access to the file."""

    __tablename__ = "document_links"
    document_id: Mapped[uuid.UUID] = fk("documents.id", "RESTRICT", index=True)
    project_id: Mapped[uuid.UUID | None] = fk("projects.id", "CASCADE", index=True)
    task_id: Mapped[uuid.UUID | None] = fk("tasks.id", "CASCADE", index=True)
    meeting_id: Mapped[uuid.UUID | None] = fk("meetings.id", "CASCADE", index=True)
    request_id: Mapped[uuid.UUID | None] = fk("employee_requests.id", "CASCADE", index=True)
    created_by: Mapped[uuid.UUID | None] = fk("users.id", "SET NULL")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    document: Mapped[Document] = relationship(lazy="joined")
    __table_args__ = (
        CheckConstraint("num_nonnulls(project_id, task_id, meeting_id, request_id) = 1", name="one_target"),
        UniqueConstraint(
            "document_id",
            "project_id",
            "task_id",
            "meeting_id",
            "request_id",
            name="uq_document_links_target",
            postgresql_nulls_not_distinct=True,
        ),
    )


# ── Notifications and audit ─────────────────────────────────────────────────


class Notification(Id, Base):
    __tablename__ = "notifications"
    workspace_id: Mapped[uuid.UUID] = fk("workspaces.id", "CASCADE")
    user_id: Mapped[uuid.UUID] = fk("users.id", "CASCADE")
    type: Mapped[str] = mapped_column(String(30))
    title: Mapped[str] = mapped_column(String(160))
    message: Mapped[str] = mapped_column(String(400))
    link: Mapped[str | None] = mapped_column(String(300))
    dedupe_key: Mapped[str] = mapped_column(String(200))
    read_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    __table_args__ = (
        UniqueConstraint("workspace_id", "user_id", "dedupe_key"),
        Index(None, "user_id", "workspace_id", "created_at"),
        one_of("type", NOTIFICATION_TYPES),
    )


class AuditLog(Id, Base):
    __tablename__ = "audit_logs"
    workspace_id: Mapped[uuid.UUID] = fk("workspaces.id", "CASCADE")
    actor_id: Mapped[uuid.UUID | None] = fk("users.id", "SET NULL")
    actor_name: Mapped[str] = mapped_column(String(80))
    action: Mapped[str] = mapped_column(String(30))
    entity_type: Mapped[str] = mapped_column(String(30))
    entity_id: Mapped[str | None] = mapped_column(String(40))
    entity_label: Mapped[str] = mapped_column(String(200))
    changes: Mapped[dict | None]
    reason: Mapped[str | None] = mapped_column(String(500))
    ip: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    __table_args__ = (
        Index(None, "workspace_id", "created_at"),
        Index(None, "workspace_id", "entity_type", "entity_id"),
    )


# ── Telegram ────────────────────────────────────────────────────────────────


class TelegramSettings(Stamps, Base):
    __tablename__ = "telegram_settings"
    workspace_id: Mapped[uuid.UUID] = fk("workspaces.id", "CASCADE", primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    bot_token: Mapped[str | None] = mapped_column(Text)  # encrypted, see core/crypto.py
    bot_id: Mapped[int | None] = mapped_column(BigInteger)
    bot_username: Mapped[str | None] = mapped_column(String(64))
    language: Mapped[str] = mapped_column(String(5), default="en")
    last_test_at: Mapped[datetime | None]  # the last one that worked
    last_error: Mapped[str | None] = mapped_column(String(300))
    # Where reading the bot's messages continues; only used while someone links an account.
    update_offset: Mapped[int] = mapped_column(BigInteger, default=0)
    __table_args__ = (one_of("language", ("en", "km", "both")),)


class TelegramDestination(Scoped, Base):
    __tablename__ = "telegram_destinations"
    name: Mapped[str] = mapped_column(String(80))
    chat_id: Mapped[str] = mapped_column(String(40))
    topic_id: Mapped[int | None] = mapped_column(Integer)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    __table_args__ = (
        Index("uq_telegram_destinations_workspace_name", "workspace_id", text("lower(name)"), unique=True),
        Index(
            "uq_telegram_destinations_default", "workspace_id", unique=True, postgresql_where=text("is_default")
        ),
    )


class TelegramEventRule(Base):
    """A choice that differs from the default. No destination means the default one."""

    __tablename__ = "telegram_event_rules"
    workspace_id: Mapped[uuid.UUID] = fk("workspaces.id", "CASCADE", primary_key=True)
    event: Mapped[str] = mapped_column(String(40), primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean)
    destination_id: Mapped[uuid.UUID | None] = fk("telegram_destinations.id", "SET NULL", index=True)


class TelegramTemplate(Base):
    __tablename__ = "telegram_templates"
    workspace_id: Mapped[uuid.UUID] = fk("workspaces.id", "CASCADE", primary_key=True)
    event: Mapped[str] = mapped_column(String(40), primary_key=True)
    en: Mapped[str | None] = mapped_column(String(1000))
    km: Mapped[str | None] = mapped_column(String(1000))


class TelegramAccount(Id, Base):
    """A person's own chat with the bot."""

    __tablename__ = "telegram_accounts"
    workspace_id: Mapped[uuid.UUID] = fk("workspaces.id", "CASCADE")
    user_id: Mapped[uuid.UUID] = fk("users.id", "CASCADE", index=True)
    chat_id: Mapped[str] = mapped_column(String(40))
    username: Mapped[str | None] = mapped_column(String(64))
    linked_at: Mapped[datetime] = mapped_column(server_default=func.now())
    blocked_at: Mapped[datetime | None]
    __table_args__ = (UniqueConstraint("workspace_id", "user_id"), UniqueConstraint("workspace_id", "chat_id"))


class TelegramLinkCode(Base):
    """Proves to the bot who is writing. Works once, for ten minutes; only its hash is stored."""

    __tablename__ = "telegram_link_codes"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspace_id: Mapped[uuid.UUID] = fk("workspaces.id", "CASCADE")
    user_id: Mapped[uuid.UUID] = fk("users.id", "CASCADE", index=True)
    expires_at: Mapped[datetime]


class TelegramOutbox(Id, Base):
    """Messages to send, and afterwards the record of what happened to them."""

    __tablename__ = "telegram_outbox"
    workspace_id: Mapped[uuid.UUID] = fk("workspaces.id", "CASCADE")
    event: Mapped[str] = mapped_column(String(40))
    destination_id: Mapped[uuid.UUID | None] = fk("telegram_destinations.id", "SET NULL", index=True)
    user_id: Mapped[uuid.UUID | None] = fk("users.id", "CASCADE", index=True)  # personal messages only
    destination_name: Mapped[str] = mapped_column(String(80))
    chat_id: Mapped[str] = mapped_column(String(40))
    topic_id: Mapped[int | None] = mapped_column(Integer)
    body: Mapped[str] = mapped_column(Text)
    dedupe_key: Mapped[str] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(10), default="pending")
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    next_attempt_at: Mapped[datetime]
    message_id: Mapped[int | None] = mapped_column(BigInteger)
    error: Mapped[str | None] = mapped_column(String(300))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    sent_at: Mapped[datetime | None]
    __table_args__ = (
        UniqueConstraint("workspace_id", "dedupe_key"),
        Index(None, "workspace_id", "created_at"),
        Index("ix_telegram_outbox_due", "next_attempt_at", postgresql_where=text("status IN ('pending', 'sending')")),
        one_of("status", ("pending", "sending", "sent", "failed", "cancelled")),
    )
