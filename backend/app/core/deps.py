import uuid
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from functools import cached_property
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session as DbSession

from app.core.config import get_settings
from app.core.db import Db
from app.core.errors import ApiError, forbidden
from app.core.permissions import CATALOGUE, MODULE_OF, RANK, SYSTEM_ONLY
from app.core.security import CSRF_HEADER, SESSION_COOKIE, csrf_valid, token_hash
from app.models import Department, Employee, Membership, Session, User, Workspace

SAFE = {"GET", "HEAD", "OPTIONS"}


def client_ip(request: Request) -> str:
    """The caller's address. Forwarded headers count only for the configured number of trusted proxies."""
    hops = get_settings().trusted_proxies
    chain = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]
    if hops and len(chain) >= hops:
        return chain[-hops][:64]
    return request.client.host if request.client else "unknown"


@dataclass
class Ctx:
    """Who is calling, in which workspace, and what they may do. Built from the session, never from the client."""

    db: DbSession
    session: Session
    user: User
    workspace: Workspace
    membership: Membership
    ip: str
    permissions: dict[str, str] = field(default_factory=dict)

    @property
    def workspace_id(self) -> uuid.UUID:
        return self.workspace.id

    @property
    def is_admin(self) -> bool:
        return any(r.key == "admin" for r in self.membership.roles)

    @property
    def modules(self) -> dict[str, bool]:
        return self.workspace.settings.modules

    @cached_property
    def tz(self) -> ZoneInfo:
        return ZoneInfo(self.workspace.settings.timezone)

    def today(self) -> date:
        return datetime.now(self.tz).date()

    @cached_property
    def employee(self) -> Employee | None:
        return self.db.scalar(
            select(Employee).where(Employee.workspace_id == self.workspace_id, Employee.user_id == self.user.id)
        )

    def module_on(self, module: str) -> bool:
        return self.modules.get(module, True)

    def scope(self, code: str) -> str | None:
        """'own', 'team', 'all', or None when not allowed (or its module is off)."""
        module = MODULE_OF.get(code.split(".")[0])
        if module and not self.module_on(module):
            return None
        return self.permissions.get(code)

    def can(self, code: str) -> bool:
        return self.scope(code) is not None

    def require(self, code: str) -> None:
        module = MODULE_OF.get(code.split(".")[0])
        if module and not self.module_on(module):
            raise ApiError(403, "module_disabled", "This module is turned off for the workspace.")
        if not self.can(code):
            raise forbidden()

    @cached_property
    def team_ids(self) -> set[uuid.UUID]:
        """Me, everyone who reports to me (directly or not), and the departments I head."""
        if not self.employee:
            return set()
        base = select(Employee.id).where(Employee.id == self.employee.id)
        headed = select(Department.id).where(Department.head_id == self.employee.id)
        in_departments = select(Employee.id).where(Employee.department_id.in_(headed))
        tree = base.union(in_departments).cte("team", recursive=True)
        tree = tree.union(select(Employee.id).where(Employee.manager_id == tree.c.id))
        return set(self.db.scalars(select(tree.c.id)))

    def employee_ids(self, code: str) -> set[uuid.UUID] | None:
        """Employees whose records this permission covers; None means everyone in the workspace."""
        scope = self.scope(code)
        if scope == "all":
            return None
        if scope == "team":
            return self.team_ids
        return {self.employee.id} if scope == "own" and self.employee else set()

    def covers(self, code: str, employee_id: uuid.UUID | None) -> bool:
        ids = self.employee_ids(code)
        return ids is None or employee_id in ids

    def need_employee(self) -> Employee:
        if not self.employee or self.employee.status != "active":
            raise ApiError(409, "no_employee", "Your account isn't linked to an active employee profile.")
        return self.employee


def permissions_of(membership: Membership) -> dict[str, str]:
    """Several roles add up: the widest scope wins. Admin has everything, including permissions added later."""
    found = _from_roles(membership)
    if membership.user.is_system_admin:
        return found
    return {code: scope for code, scope in found.items() if not code.startswith(SYSTEM_ONLY)}


def _from_roles(membership: Membership) -> dict[str, str]:
    if any(r.key == "admin" for r in membership.roles):
        return dict.fromkeys(CATALOGUE, "all")
    found: dict[str, str] = {}
    for role in membership.roles:
        for p in role.permissions:
            if p.permission_code in CATALOGUE and RANK[p.scope] >= RANK.get(found.get(p.permission_code, ""), -1):
                found[p.permission_code] = p.scope
    return found


def system_ctx(db: DbSession, workspace: Workspace) -> Ctx:
    """The server itself, for jobs without a person. It may only look at attendance."""
    ctx = Ctx(db, None, None, workspace, None, "", {"attendance.view": "all"})
    ctx.__dict__["employee"] = None
    return ctx


def check_origin(request: Request) -> None:
    origin = request.headers.get("origin")
    if request.method not in SAFE and origin and origin.rstrip("/") not in get_settings().origins:
        raise ApiError(403, "bad_origin", "This request came from an address that isn't allowed.")


def signed_in(request: Request, db: Db) -> Ctx:
    check_origin(request)
    ended = ApiError(401, "not_signed_in", "Your session has ended. Sign in again.")
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        raise ended
    now = datetime.now(UTC)
    session = db.scalar(select(Session).where(Session.token_hash == token_hash(token)))
    if not session or session.revoked_at or session.expires_at <= now:
        raise ended
    if request.method not in SAFE and not csrf_valid(token, request.headers.get(CSRF_HEADER)):
        raise ApiError(403, "csrf_failed", "This page is out of date. Refresh it and try again.")
    user = db.get(User, session.user_id)
    membership = db.scalar(
        select(Membership).where(Membership.workspace_id == session.workspace_id, Membership.user_id == session.user_id)
    )
    if not user or not user.is_active or not membership or membership.status != "active":
        raise ended
    if now - session.last_seen_at > timedelta(minutes=5):
        session.last_seen_at = now
        db.commit()
    workspace = db.get(Workspace, session.workspace_id)
    return Ctx(db, session, user, workspace, membership, client_ip(request), permissions_of(membership))


def member(ctx: Annotated[Ctx, Depends(signed_in)]) -> Ctx:
    """Signed in and past the first-password step."""
    if ctx.user.must_change_password:
        raise ApiError(403, "password_change_required", "Choose a new password to continue.")
    return ctx


SignedIn = Annotated[Ctx, Depends(signed_in)]
Member = Annotated[Ctx, Depends(member)]


def allow(code: str):
    """`ctx: Annotated[Ctx, allow("projects.view")]`: 403 unless the caller holds the permission in any scope."""
    assert code in CATALOGUE, code

    def check(ctx: Member) -> Ctx:
        ctx.require(code)
        return ctx

    return Depends(check)
