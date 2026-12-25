from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Request, Response
from sqlalchemy import delete, func, select, update

from app.core.api import In, text
from app.core.config import get_settings
from app.core.db import Db
from app.core.deps import Ctx, SignedIn, check_origin, client_ip, permissions_of
from app.core.errors import ApiError, invalid
from app.core.permissions import MODULE_OF
from app.core.security import (
    CSRF_COOKIE,
    SESSION_COOKIE,
    csrf_token,
    hash_password,
    new_token,
    token_hash,
    verify_password,
)
from app.models import LoginAttempt, Membership, Session, User, Workspace
from app.services.audit import audit

router = APIRouter(tags=["auth"])

WINDOW = timedelta(minutes=15)
PER_ACCOUNT, PER_ADDRESS = 5, 30


class Login(In):
    email: text(254)
    password: text(200)


class PasswordChange(In):
    current_password: text(200)
    new_password: text(200, 8)


def session_out(ctx: Ctx) -> dict[str, Any]:
    user, workspace, settings = ctx.user, ctx.workspace, ctx.workspace.settings
    return {
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "phone": user.phone,
            "avatar_url": user.avatar_url,
            "must_change_password": user.must_change_password,
            "created_at": user.created_at,
        },
        "workspace": {
            "id": workspace.id,
            "name": workspace.name,
            "logo_url": workspace.logo_url,
            "timezone": settings.timezone,
            "locale": settings.locale,
            "modules": settings.modules,
        },
        "roles": [r.name for r in ctx.membership.roles],
        # Permissions of modules that are off are left out, so the screens hide them.
        "permissions": {
            code: scope
            for code, scope in ctx.permissions.items()
            if ctx.module_on(MODULE_OF.get(code.split(".")[0], ""))
        },
        "employee": ctx.employee and {"id": ctx.employee.id, "name": ctx.employee.name, "code": ctx.employee.code},
    }


@router.post("/auth/login")
def login(body: Login, request: Request, response: Response, db: Db):
    check_origin(request)
    now, ip, email = datetime.now(UTC), client_ip(request), body.email.lower()
    account_key, address_key = f"account:{email}:{ip}"[:320], f"address:{ip}"
    db.execute(delete(LoginAttempt).where(LoginAttempt.created_at < now - WINDOW))
    failed = dict(
        db.execute(
            select(LoginAttempt.key, func.count())
            .where(LoginAttempt.key.in_([account_key, address_key]))
            .group_by(LoginAttempt.key)
        ).all()
    )
    if failed.get(account_key, 0) >= PER_ACCOUNT or failed.get(address_key, 0) >= PER_ADDRESS:
        raise ApiError(429, "too_many_requests", "Too many failed sign-ins. Try again in 15 minutes.")
    user = db.scalar(select(User).where(func.lower(User.email) == email))
    membership = user and db.scalar(
        select(Membership).where(Membership.user_id == user.id, Membership.status == "active").limit(1)
    )
    correct = verify_password(body.password, user.password_hash if user else None)
    if not correct or not user.is_active or not membership:
        db.add_all([LoginAttempt(key=account_key), LoginAttempt(key=address_key)])
        db.commit()
        # The same answer for every cause, so nobody can find out which accounts exist.
        raise ApiError(401, "invalid_credentials", "The email or password is not correct.")
    config = get_settings()
    token = new_token()
    session = Session(
        user_id=user.id,
        workspace_id=membership.workspace_id,
        token_hash=token_hash(token),
        user_agent=request.headers.get("user-agent", "")[:300],
        ip=ip,
        expires_at=now + timedelta(hours=config.session_hours),
    )
    user.last_login_at = now
    db.add(session)
    db.execute(delete(LoginAttempt).where(LoginAttempt.key == account_key))
    db.commit()
    cookie = {"max_age": config.session_hours * 3600, "samesite": "lax", "secure": config.secure_cookies, "path": "/"}
    response.set_cookie(SESSION_COOKIE, token, httponly=True, **cookie)
    response.set_cookie(CSRF_COOKIE, csrf_token(token), **cookie)  # read by the page and sent back as a header
    workspace = db.get(Workspace, membership.workspace_id)
    return session_out(Ctx(db, session, user, workspace, membership, ip, permissions_of(membership)))


@router.post("/auth/logout", status_code=204)
def logout(ctx: SignedIn, response: Response):
    ctx.session.revoked_at = datetime.now(UTC)
    ctx.db.commit()
    response.delete_cookie(SESSION_COOKIE, path="/")
    response.delete_cookie(CSRF_COOKIE, path="/")


@router.get("/auth/me")
def me(ctx: SignedIn):
    return session_out(ctx)


@router.post("/auth/password", status_code=204)
def change_password(body: PasswordChange, ctx: SignedIn):
    if not verify_password(body.current_password, ctx.user.password_hash):
        raise invalid("current_password", "The current password is not correct.")
    if body.new_password == body.current_password:
        raise invalid("new_password", "Choose a password you haven't used.")
    ctx.user.password_hash = hash_password(body.new_password)
    ctx.user.must_change_password = False
    # Whoever else knew the old password is signed out.
    ctx.db.execute(
        update(Session)
        .where(Session.user_id == ctx.user.id, Session.id != ctx.session.id, Session.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC))
    )
    audit(ctx, "change_password", "user", ctx.user, ctx.user.name)
    ctx.db.commit()


@router.get("/auth/preferences")
def preferences(ctx: SignedIn) -> dict[str, Any]:
    return ctx.user.preferences


@router.patch("/auth/preferences")
def save_preferences(body: dict[str, dict[str, bool | str]], ctx: SignedIn) -> dict[str, Any]:
    """Display choices of one person. The app checks each value when it reads them."""
    sections = {"appearance", "region", "notifications", "documents"}
    if set(body) - sections or any(len(v) > 20 or any(len(str(x)) > 64 for x in v.values()) for v in body.values()):
        raise invalid("preferences", "Unknown setting.")
    stored = ctx.user.preferences
    ctx.user.preferences = {**stored, **{k: {**stored.get(k, {}), **v} for k, v in body.items()}}
    ctx.db.commit()
    return ctx.user.preferences
