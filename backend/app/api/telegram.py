"""Settings > Telegram Integration, and each person's own link to the bot."""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query
from pydantic import Field
from sqlalchemy import delete, func, or_, select

from app.core import crypto
from app.core.api import In, Pages, changed, find, find_ref, text
from app.core.deps import Ctx, Member, allow
from app.core.errors import ApiError, conflict, invalid, not_found
from app.models import (
    TelegramAccount,
    TelegramDestination,
    TelegramEventRule,
    TelegramOutbox,
    TelegramSettings,
    TelegramTemplate,
)
from app.services import telegram as tg
from app.services.audit import audit
from app.services.telegram_events import EVENTS, SAMPLE, allowed, unknown_variables
from app.services.telegram_link import new_link

router = APIRouter(prefix="/telegram", tags=["telegram"])

Manage = Annotated[Ctx, allow("telegram.manage")]
Events = Annotated[Ctx, allow("telegram.events")]
Logs = Annotated[Ctx, allow("telegram.logs")]
Retry = Annotated[Ctx, allow("telegram.retry")]


def own_settings(ctx: Ctx, lock: bool = False) -> TelegramSettings:
    row = ctx.db.get(TelegramSettings, ctx.workspace_id, with_for_update=lock or None)
    if not row:
        row = TelegramSettings(workspace_id=ctx.workspace_id, enabled=False, language="en", update_offset=0)
        ctx.db.add(row)
        ctx.db.flush()
    return row


def problem(error: tg.TelegramError, field: str | None = None) -> ApiError:
    if field and not error.temporary:
        return invalid(field, error.message)
    return ApiError(502, "telegram_error", error.message)


# ── Configuration ───────────────────────────────────────────────────────────


def destination_out(d: TelegramDestination) -> dict[str, Any]:
    return {k: getattr(d, k) for k in ("id", "name", "chat_id", "topic_id", "is_default")}


def destinations_of(ctx: Ctx) -> list[TelegramDestination]:
    query = select(TelegramDestination).where(TelegramDestination.workspace_id == ctx.workspace_id)
    return list(ctx.db.scalars(query.order_by(TelegramDestination.is_default.desc(), TelegramDestination.name)))


def settings_out(ctx: Ctx, s: TelegramSettings) -> dict[str, Any]:
    status = "not_set_up" if not s.bot_token else "error" if s.last_error else "connected"
    return {
        "available": crypto.available(),
        "enabled": s.enabled,
        # Only that there is one. The token itself never leaves the server again.
        "has_token": bool(s.bot_token),
        "bot_username": s.bot_username,
        "language": s.language,
        "status": status,
        "last_test_at": s.last_test_at,
        "last_error": s.last_error,
        "destinations": [destination_out(d) for d in destinations_of(ctx)],
    }


@router.get("")
def get_configuration(ctx: Manage):
    return settings_out(ctx, own_settings(ctx))


class ConfigurationIn(In):
    enabled: bool | None = None
    bot_token: text(120) | None = None
    language: Literal["en", "km", "both"] | None = None


@router.patch("")
def update_configuration(body: ConfigurationIn, ctx: Manage):
    if not crypto.available():
        raise conflict("WMS_ENCRYPTION_KEY is not set on the server.", "no_encryption_key")
    s, changes = own_settings(ctx, lock=True), {}
    if body.bot_token:
        try:
            bot = tg.call(body.bot_token, "getMe")
        except tg.TelegramError as error:
            raise problem(error, "bot_token") from None
        if s.bot_id != bot["id"]:
            # People talked to the old bot; the new one can't write to them.
            ctx.db.execute(delete(TelegramAccount).where(TelegramAccount.workspace_id == ctx.workspace_id))
            s.update_offset = 0
        changes["bot"] = [s.bot_username, bot["username"]]
        s.bot_token = crypto.seal(body.bot_token, tg.purpose(ctx.workspace_id))
        s.bot_id, s.bot_username = bot["id"], bot["username"]
        s.last_error, s.last_test_at = None, datetime.now(UTC)
    if body.enabled and not s.bot_token:
        raise conflict("Enter the bot token first.")
    changes |= changed(s, body.model_dump(include={"enabled", "language"}, exclude_none=True))
    if body.enabled is False:
        tg.cancel(ctx.db, "Telegram was turned off.", TelegramOutbox.workspace_id == ctx.workspace_id)
    if changes:
        audit(ctx, "update", "telegram", None, "Telegram settings", changes)
    ctx.db.commit()
    return settings_out(ctx, s)


@router.delete("/token")
def remove_token(ctx: Manage):
    """Forgets the bot and everybody's link to it."""
    s = own_settings(ctx, lock=True)
    s.enabled, s.bot_token, s.bot_id, s.bot_username, s.last_error = False, None, None, None, None
    ctx.db.execute(delete(TelegramAccount).where(TelegramAccount.workspace_id == ctx.workspace_id))
    tg.cancel(ctx.db, "Telegram was turned off.", TelegramOutbox.workspace_id == ctx.workspace_id)
    audit(ctx, "delete", "telegram", None, "Telegram bot token")
    ctx.db.commit()
    return settings_out(ctx, s)


@router.post("/test")
def test_connection(ctx: Manage):
    """Asks Telegram about the bot and every destination, without sending anything."""
    s = own_settings(ctx)
    results = []
    try:
        token = tg.token_of(s)
        bot = tg.call(token, "getMe")
    except tg.TelegramError as error:
        s.last_error = error.message
        ctx.db.commit()
        raise problem(error) from None
    s.bot_username, s.last_error, s.last_test_at = bot["username"], None, datetime.now(UTC)
    for d in destinations_of(ctx):
        try:
            chat = tg.call(token, "getChat", chat_id=d.chat_id)
            results.append({"name": d.name, "ok": True, "message": chat.get("title") or chat.get("username") or ""})
        except tg.TelegramError as error:
            results.append({"name": d.name, "ok": False, "message": error.message})
    ctx.db.commit()
    return {"bot_username": s.bot_username, "destinations": results}


class DestinationIn(In):
    name: text(80)
    chat_id: text(40)
    topic_id: Annotated[int, Field(ge=1, le=2**31 - 1)] | None = None
    is_default: bool = False


def save_destination(ctx: Ctx, row: TelegramDestination, body: DestinationIn) -> dict[str, Any]:
    if not tg.CHAT.fullmatch(body.chat_id):
        raise invalid("chat_id", "Enter a number such as -1001234567890, or @channelname.")
    s = own_settings(ctx, lock=True)
    if row.chat_id != body.chat_id:
        try:
            tg.call(tg.token_of(s), "getChat", chat_id=body.chat_id)
        except tg.TelegramError as error:
            raise problem(error, "bot_token" if error.kind == "token" else "chat_id") from None
    others = [d for d in destinations_of(ctx) if d.id != row.id]
    default = body.is_default or row.is_default or not any(d.is_default for d in others)
    if default:
        for d in others:
            d.is_default = False
        ctx.db.flush()
    return changed(row, {**body.model_dump(), "is_default": default})


@router.post("/destinations", status_code=201)
def add_destination(body: DestinationIn, ctx: Manage):
    row = TelegramDestination(id=uuid.uuid4(), workspace_id=ctx.workspace_id)
    save_destination(ctx, row, body)
    ctx.db.add(row)
    ctx.db.flush()
    audit(ctx, "create", "telegram", row, row.name)
    ctx.db.commit()
    return destination_out(row)


@router.patch("/destinations/{id}")
def update_destination(id: uuid.UUID, body: DestinationIn, ctx: Manage):
    row = find(ctx, TelegramDestination, id, "Destination")
    changes = save_destination(ctx, row, body)
    if changes:
        audit(ctx, "update", "telegram", row, row.name, changes)
    ctx.db.commit()
    return destination_out(row)


@router.delete("/destinations/{id}", status_code=204)
def remove_destination(id: uuid.UUID, ctx: Manage):
    row = find(ctx, TelegramDestination, id, "Destination")
    if row.is_default and len(destinations_of(ctx)) > 1:
        raise conflict("Make another destination the default first.")
    audit(ctx, "delete", "telegram", row, row.name)
    tg.cancel(ctx.db, "The destination was removed.", TelegramOutbox.destination_id == row.id)
    ctx.db.delete(row)
    ctx.db.commit()


@router.post("/destinations/{id}/test")
def send_test(id: uuid.UUID, ctx: Manage):
    """Sends right away, so the answer can be shown. Also works before the integration is turned on."""
    d, s = find(ctx, TelegramDestination, id, "Destination"), own_settings(ctx)
    now = datetime.now(UTC)
    message = tg.both(
        s.language,
        f"Test message from {ctx.workspace.name}. Telegram is connected.",
        f"សារសាកល្បងពី {ctx.workspace.name}។ Telegram ត្រូវបានភ្ជាប់។",
    )
    row = TelegramOutbox(
        workspace_id=ctx.workspace_id,
        event="test",
        destination_id=d.id,
        destination_name=d.name,
        chat_id=d.chat_id,
        topic_id=d.topic_id,
        body=message,
        dedupe_key=f"test:{uuid.uuid4()}",
        status="sent",
        attempts=1,
        next_attempt_at=now,
    )
    failure = None
    try:
        row.message_id = tg.send(tg.token_of(s), d.chat_id, message, d.topic_id)
        row.sent_at = s.last_test_at = now
        s.last_error = None
    except tg.TelegramError as error:
        failure, row.status, row.error = error, "failed", error.message
        if error.kind == "token":
            s.last_error = error.message
    ctx.db.add(row)
    ctx.db.commit()
    if failure:
        raise problem(failure)
    return {"sent": True}


# ── Events ──────────────────────────────────────────────────────────────────


def event_id(event: str) -> str:
    if event not in EVENTS:
        raise not_found("Event")
    return event


@router.get("/events")
def events(ctx: Events):
    rules = {
        r.event: r
        for r in ctx.db.scalars(select(TelegramEventRule).where(TelegramEventRule.workspace_id == ctx.workspace_id))
    }
    return {
        "destinations": [{"id": d.id, "name": d.name, "is_default": d.is_default} for d in destinations_of(ctx)],
        "events": [
            {
                "event": key,
                "group": e.group,
                "enabled": rules[key].enabled if key in rules else e.default_on,
                "destination_id": rules[key].destination_id if key in rules else None,
            }
            for key, e in EVENTS.items()
        ],
    }


class RuleIn(In):
    enabled: bool
    destination_id: uuid.UUID | None = None


@router.put("/events/{event}")
def save_event(event: str, body: RuleIn, ctx: Events):
    event_id(event)
    find_ref(ctx, TelegramDestination, body.destination_id, "destination_id", "Destination")
    rule = ctx.db.get(TelegramEventRule, (ctx.workspace_id, event))
    if not rule:
        rule = TelegramEventRule(workspace_id=ctx.workspace_id, event=event, enabled=EVENTS[event].default_on)
        ctx.db.add(rule)
    changes = changed(rule, body.model_dump())
    if changes:
        audit(ctx, "update", "telegram", None, f"Telegram event {event}", changes)
    ctx.db.commit()
    return {"event": event, "group": EVENTS[event].group, **body.model_dump()}


# ── Templates ───────────────────────────────────────────────────────────────


class TemplateIn(In):
    en: text(1000)
    km: text(1000)


def template_out(ctx: Ctx, event: str, own: TelegramTemplate | None) -> dict[str, Any]:
    e = EVENTS[event]
    return {
        "event": event,
        "group": e.group,
        "variables": allowed(event),
        "customised": own is not None,
        "en": (own and own.en) or e.en,
        "km": (own and own.km) or e.km,
    }


@router.get("/templates")
def templates(ctx: Events):
    query = select(TelegramTemplate).where(TelegramTemplate.workspace_id == ctx.workspace_id)
    own = {t.event: t for t in ctx.db.scalars(query)}
    return [template_out(ctx, event, own.get(event)) for event in EVENTS]


def check_template(event: str, body: TemplateIn) -> None:
    for field in ("en", "km"):
        unknown = unknown_variables(event, getattr(body, field))
        if unknown:
            raise invalid(field, f"Unknown: {', '.join('{' + v + '}' for v in unknown)}")


@router.put("/templates/{event}")
def save_template(event: str, body: TemplateIn, ctx: Events):
    check_template(event_id(event), body)
    row = ctx.db.get(TelegramTemplate, (ctx.workspace_id, event))
    if not row:
        row = TelegramTemplate(workspace_id=ctx.workspace_id, event=event)
        ctx.db.add(row)
    row.en, row.km = body.en, body.km
    audit(ctx, "update", "telegram", None, f"Telegram text {event}")
    ctx.db.commit()
    return template_out(ctx, event, row)


@router.delete("/templates/{event}")
def reset_template(event: str, ctx: Events):
    row = ctx.db.get(TelegramTemplate, (ctx.workspace_id, event_id(event)))
    if row:
        ctx.db.delete(row)
        audit(ctx, "reset", "telegram", None, f"Telegram text {event}")
        ctx.db.commit()
    return template_out(ctx, event, None)


@router.post("/templates/{event}/preview")
def preview(event: str, body: TemplateIn, ctx: Events) -> dict[str, str]:
    check_template(event_id(event), body)
    s = own_settings(ctx)
    values = {**SAMPLE, "workspace": ctx.workspace.name, "link": tg.link_to("/dashboard")}
    return {"text": tg.compose(event, body.model_dump(), s.language, values)}


# ── Deliveries ──────────────────────────────────────────────────────────────


@router.get("/deliveries")
def deliveries(
    ctx: Logs,
    paging: Pages,
    status: Literal["pending", "sending", "sent", "failed", "cancelled"] | None = None,
    group: Annotated[str | None, Query(max_length=20)] = None,
):
    query = select(TelegramOutbox).where(TelegramOutbox.workspace_id == ctx.workspace_id)
    if status:
        query = query.where(TelegramOutbox.status == status)
    if group:
        query = query.where(TelegramOutbox.event.in_([k for k, e in EVENTS.items() if e.group == group]))
    if paging.q:
        like = paging.like()
        found = [c.ilike(like) for c in (TelegramOutbox.event, TelegramOutbox.destination_name, TelegramOutbox.error)]
        query = query.where(or_(*found))
    order = {k: getattr(TelegramOutbox, k) for k in ("created_at", "sent_at", "status", "attempts", "event")}
    order["destination"] = func.lower(TelegramOutbox.destination_name)
    rows, total = paging.run(ctx, query.order_by(*paging.order(order, "-created_at", TelegramOutbox.id)))
    keys = ("id", "event", "status", "attempts", "error", "created_at", "sent_at")
    return paging.result(
        [{**{k: getattr(r, k) for k in keys}, "destination": r.destination_name} for r in rows], total
    )


@router.post("/deliveries/{id}/retry", status_code=204)
def retry(id: uuid.UUID, ctx: Retry):
    row = find(ctx, TelegramOutbox, id, "Message", lock=True)
    if row.status not in ("failed", "cancelled"):
        raise conflict("Only messages that failed can be sent again.")
    s = own_settings(ctx)
    if not s.enabled:
        raise conflict("Turn on Telegram first.")
    # Where it goes may have been corrected since, or no longer be wanted.
    if row.user_id:
        target = ctx.db.scalar(
            select(TelegramAccount).where(
                TelegramAccount.workspace_id == ctx.workspace_id, TelegramAccount.user_id == row.user_id
            )
        )
    else:
        target = row.destination_id and ctx.db.get(TelegramDestination, row.destination_id)
    if not target:
        raise conflict("This destination no longer exists.")
    row.chat_id, row.topic_id = target.chat_id, getattr(target, "topic_id", None)
    row.status, row.error, row.next_attempt_at, row.attempts = "pending", None, datetime.now(UTC), 0
    audit(ctx, "retry", "telegram", row, f"{row.event}, {row.destination_name}")
    ctx.db.commit()


# ── A person's own account ──────────────────────────────────────────────────


def account_of(ctx: Ctx) -> TelegramAccount | None:
    return ctx.db.scalar(
        select(TelegramAccount).where(
            TelegramAccount.workspace_id == ctx.workspace_id, TelegramAccount.user_id == ctx.user.id
        )
    )


@router.get("/account")
def account(ctx: Member):
    s, a = tg.settings_of(ctx.db, ctx.workspace_id), account_of(ctx)
    return {
        "available": bool(s and s.enabled and s.bot_username),
        "linked": bool(a),
        "blocked": bool(a and a.blocked_at),
        "username": a.username if a else None,
        "linked_at": a.linked_at if a else None,
    }


@router.post("/account/link")
def link_account(ctx: Member):
    s = tg.settings_of(ctx.db, ctx.workspace_id)
    if not s or not s.enabled or not s.bot_username:
        raise conflict("Telegram isn't set up for this workspace.")
    url, expires = new_link(ctx.db, s, ctx.user.id)
    ctx.db.commit()
    return {"url": url, "expires_at": expires}


@router.delete("/account", status_code=204)
def unlink_account(ctx: Member):
    a = account_of(ctx)
    if a:
        mine = (TelegramOutbox.workspace_id == ctx.workspace_id, TelegramOutbox.user_id == ctx.user.id)
        tg.cancel(ctx.db, "The account was unlinked.", *mine)
        ctx.db.delete(a)
        audit(ctx, "unlink", "telegram", ctx.user, ctx.user.name)
        ctx.db.commit()
