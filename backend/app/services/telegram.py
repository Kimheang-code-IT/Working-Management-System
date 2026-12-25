"""Telegram: the Bot API, and the outbox that business code writes to.

`publish` runs inside the caller's transaction, so a message exists exactly when its event does. The worker sends it
later; nothing that goes wrong with Telegram can reach the business operation.
"""

import logging
import re
import uuid
from collections.abc import Iterable
from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core import crypto
from app.core.config import get_settings
from app.models import (
    Membership,
    TelegramAccount,
    TelegramDestination,
    TelegramEventRule,
    TelegramOutbox,
    TelegramSettings,
    TelegramTemplate,
    User,
    Workspace,
)
from app.services.telegram_events import EVENTS, PERSONAL, fill

log = logging.getLogger("wms.telegram")
# These write the request address, and with it the bot token, to the log.
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)

TOKEN = re.compile(r"\d{5,20}:[A-Za-z0-9_-]{30,100}")
CHAT = re.compile(r"-?\d{1,20}|@[A-Za-z]\w{4,31}")
MAX_ATTEMPTS = 6
WAIT = (30, 120, 600, 3600, 6 * 3600)  # seconds before the next attempt


# ── Bot API ─────────────────────────────────────────────────────────────────


class TelegramError(Exception):
    """`message` can be shown to people. It never repeats what Telegram or the network layer said, because that may
    contain the token."""

    def __init__(self, kind: str, message: str, retry_after: int = 0, new_chat: str | None = None):
        super().__init__(message)
        self.kind, self.message, self.retry_after, self.new_chat = kind, message, retry_after, new_chat

    @property
    def temporary(self) -> bool:
        return self.kind in ("network", "rate", "server")


def call(token: str, method: str, **params: Any) -> Any:
    if not TOKEN.fullmatch(token):
        raise TelegramError("token", "The bot token is not valid.")
    url = f"{get_settings().telegram_api_url.rstrip('/')}/bot{token}/{method}"
    try:
        answer = httpx.post(url, json=params, timeout=httpx.Timeout(10, read=30))
        body = answer.json()
    except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout):
        raise TelegramError("network", "Telegram can't be reached.") from None
    except httpx.HTTPError:
        # It was sent, but the answer got lost. Sending again could deliver it twice.
        raise TelegramError("unknown", "Telegram didn't answer. The message may have arrived.") from None
    except ValueError:
        raise TelegramError("server", "Telegram gave an answer that can't be read.") from None
    if isinstance(body, dict) and body.get("ok"):
        return body.get("result")
    code, text = answer.status_code, str((body or {}).get("description", "")).lower()
    extra = (body or {}).get("parameters") or {}
    if code == 429:
        raise TelegramError("rate", "Telegram asked to slow down.", retry_after=int(extra.get("retry_after", 5)))
    if code in (401, 404):
        raise TelegramError("token", "The bot token is not valid.")
    if extra.get("migrate_to_chat_id"):
        raise TelegramError("moved", "The group has a new chat ID.", new_chat=str(extra["migrate_to_chat_id"]))
    if code == 403:
        raise TelegramError("blocked", "The bot was blocked or removed from this chat.")
    if code == 409:
        raise TelegramError("busy", "The bot is already used by another program, so accounts can't be linked.")
    if "thread not found" in text:
        raise TelegramError("chat", "The topic ID was not found in this group.")
    if code == 400 and "chat" in text:
        raise TelegramError("chat", "The chat was not found. Add the bot to it and check the chat ID.")
    if code >= 500:
        raise TelegramError("server", "Telegram has a problem at the moment.")
    raise TelegramError("refused", "Telegram refused the message.")


def send(token: str, chat_id: str, text: str, topic_id: int | None = None) -> int:
    """Plain text without markup, so names and titles can't change how a message looks."""
    params = {"chat_id": chat_id, "text": text, "link_preview_options": {"is_disabled": True}}
    if topic_id:
        params["message_thread_id"] = topic_id
    return call(token, "sendMessage", **params)["message_id"]


def settings_of(db: Session, workspace_id: uuid.UUID) -> TelegramSettings | None:
    return db.get(TelegramSettings, workspace_id)


def purpose(workspace_id: uuid.UUID) -> str:
    return f"telegram:{workspace_id}"


def token_of(settings: TelegramSettings) -> str:
    try:
        token = settings.bot_token and crypto.unseal(settings.bot_token, purpose(settings.workspace_id))
    except crypto.NoKey as error:
        raise TelegramError("token", str(error)) from None
    if not token:
        raise TelegramError("token", "Enter the bot token again.")
    return token


# ── Outbox ──────────────────────────────────────────────────────────────────


def link_to(path: str | None) -> str:
    return f"{get_settings().app_address}{path}" if path else ""


def templates_of(db: Session, workspace_id: uuid.UUID, event: str) -> dict[str, str]:
    own = db.get(TelegramTemplate, (workspace_id, event))
    return {"en": (own and own.en) or EVENTS[event].en, "km": (own and own.km) or EVENTS[event].km}


def both(language: str, en: str, km: str) -> str:
    return {"en": en, "km": km}.get(language, f"{en.strip()}\n\n{km}").strip()[:4000]


def compose(event: str, texts: dict[str, str], language: str, values: dict[str, Any]) -> str:
    return both(language, *(fill(event, texts[k], values) for k in ("en", "km")))


def _add(db: Session, **values: Any) -> bool:
    row = {"id": uuid.uuid4(), "status": "pending", "attempts": 0, "next_attempt_at": datetime.now(UTC), **values}
    query = insert(TelegramOutbox).values(row).on_conflict_do_nothing().returning(TelegramOutbox.id)
    return db.scalar(query) is not None


def on(db: Session, workspace: Workspace) -> TelegramSettings | None:
    settings = settings_of(db, workspace.id)
    return settings if settings and settings.enabled and settings.bot_token else None


def wants(db: Session, workspace: Workspace, event: str) -> bool:
    rule = on(db, workspace) and db.get(TelegramEventRule, (workspace.id, event))
    return bool(on(db, workspace)) and (rule.enabled if rule else EVENTS[event].default_on)


def cancel(db: Session, reason: str, *which: Any) -> None:
    """Messages that wait and shouldn't be sent any more."""
    query = update(TelegramOutbox).where(TelegramOutbox.status == "pending", *which)
    db.execute(query.values(status="cancelled", error=reason))


def publish(
    db: Session, workspace: Workspace, event: str, key: str, values: dict[str, Any], path: str | None = None
) -> bool:
    """Queues a message for `event` if the workspace wants it. `key` names the event, so repeating it changes nothing.

    Never fails because of Telegram: telling people is less important than what happened.
    """
    db.flush()  # a mistake in the caller's own changes must reach the caller
    try:
        with db.begin_nested():
            settings = on(db, workspace)
            if not wants(db, workspace, event):
                return False
            rule = db.get(TelegramEventRule, (workspace.id, event))
            destination = destination_for(db, workspace.id, rule)
            if not destination:
                return False
            values = {**values, "workspace": workspace.name, "link": link_to(path)}
            return _add(
                db,
                workspace_id=workspace.id,
                event=event,
                destination_id=destination.id,
                destination_name=destination.name,
                chat_id=destination.chat_id,
                topic_id=destination.topic_id,
                body=compose(event, templates_of(db, workspace.id, event), settings.language, values),
                dedupe_key=f"{event}:{key}"[:200],
            )
    except Exception:
        log.exception("Could not queue %s", event)
        return False


def destination_for(
    db: Session, workspace_id: uuid.UUID, rule: TelegramEventRule | None
) -> TelegramDestination | None:
    if rule and rule.destination_id:
        return db.get(TelegramDestination, rule.destination_id)
    query = select(TelegramDestination).where(TelegramDestination.workspace_id == workspace_id)
    return db.scalar(query.where(TelegramDestination.is_default))


def publish_personal(
    db: Session, workspace: Workspace, user_ids: Iterable[uuid.UUID], type: str, path: str, key: str
) -> None:
    """The people who linked their Telegram account also get their inbox entries there."""
    db.flush()
    try:
        with db.begin_nested():
            settings = on(db, workspace)
            if not settings:
                return
            accounts = db.scalars(
                select(TelegramAccount).where(
                    TelegramAccount.workspace_id == workspace.id,
                    TelegramAccount.user_id.in_(list(user_ids)),
                    TelegramAccount.blocked_at.is_(None),
                )
            ).all()
            for account in accounts:
                _add(
                    db,
                    workspace_id=workspace.id,
                    event=f"personal.{type}",
                    user_id=account.user_id,
                    destination_name="Personal",
                    chat_id=account.chat_id,
                    body=f"{both(settings.language, *PERSONAL[type])}\n{link_to(path)}",
                    dedupe_key=f"personal:{account.user_id}:{key}"[:200],
                )
    except Exception:
        log.exception("Could not queue a personal message")


def publish_system(db: Session, event: str, key: str, values: dict[str, Any]) -> None:
    """For events of the whole server. Only workspaces with a system administrator hear about them."""
    query = (
        select(Workspace)
        .join(Membership, Membership.workspace_id == Workspace.id)
        .join(User, User.id == Membership.user_id)
        .where(User.is_system_admin, User.is_active, Membership.status == "active")
    )
    for workspace in db.scalars(query).unique().all():
        publish(db, workspace, event, key, values | local_now(workspace))


def local_now(workspace: Workspace, at: datetime | None = None) -> dict[str, str]:
    moment = (at or datetime.now(UTC)).astimezone(ZoneInfo(workspace.settings.timezone))
    return {"date": f"{moment:%Y-%m-%d}", "time": f"{moment:%H:%M}"}


# ── Delivery (worker only) ──────────────────────────────────────────────────

_ready_at: dict[tuple[uuid.UUID, str], datetime] = {}  # when a chat may get its next message


def deliver(db: Session, limit: int = 20) -> int:
    """Sends what is due. Each message is marked before it is sent, so a crash can't send it twice."""
    now = datetime.now(UTC)
    # Marked long ago but never finished: the worker stopped in between, and it may have arrived.
    db.execute(
        update(TelegramOutbox)
        .where(TelegramOutbox.status == "sending", TelegramOutbox.next_attempt_at < now - timedelta(minutes=5))
        .values(status="failed", error="The server stopped while sending. The message may have arrived.")
    )
    rows = db.scalars(
        select(TelegramOutbox)
        .join(TelegramSettings, TelegramSettings.workspace_id == TelegramOutbox.workspace_id)
        .where(TelegramOutbox.status == "pending", TelegramOutbox.next_attempt_at <= now, TelegramSettings.enabled)
        .order_by(TelegramOutbox.created_at)
        .limit(limit)
        .with_for_update(skip_locked=True, of=TelegramOutbox)
    ).all()
    ready = []
    for row in rows:
        free = _ready_at.get((row.workspace_id, row.chat_id), now)
        if free > now or any(r.chat_id == row.chat_id and r.workspace_id == row.workspace_id for r in ready):
            row.next_attempt_at = max(free, now + timedelta(seconds=1))
        else:
            row.status, row.next_attempt_at = "sending", now
            ready.append(row)
    db.commit()
    for row in ready:
        _deliver_one(db, row)
        db.commit()
    return len(ready)


def _deliver_one(db: Session, row: TelegramOutbox) -> None:
    settings = settings_of(db, row.workspace_id)
    row.attempts += 1
    chat = (row.workspace_id, row.chat_id)
    try:
        row.message_id = send(token_of(settings), row.chat_id, row.body, row.topic_id)
    except TelegramError as error:
        _failed(db, settings, row, error)
        return
    finally:
        # Telegram allows about one message a second per person and twenty a minute per group.
        pause = 3 if row.chat_id.startswith(("-", "@")) else 1
        _ready_at[chat] = max(_ready_at.get(chat, datetime.now(UTC)), datetime.now(UTC) + timedelta(seconds=pause))
    row.status, row.sent_at, row.error = "sent", datetime.now(UTC), None


def _failed(db: Session, settings: TelegramSettings, row: TelegramOutbox, error: TelegramError) -> None:
    now = datetime.now(UTC)
    row.error = error.message
    if error.kind == "moved" and row.attempts < MAX_ATTEMPTS:
        # A group that became a supergroup: follow it and send again.
        for model in (TelegramDestination, TelegramOutbox):
            db.execute(
                update(model)
                .where(model.workspace_id == row.workspace_id, model.chat_id == row.chat_id)
                .values(chat_id=error.new_chat)
            )
        db.refresh(row, ["chat_id"])
        row.status, row.next_attempt_at = "pending", now
    elif error.kind == "rate":
        until = now + timedelta(seconds=min(error.retry_after, 3600) + 1)
        _ready_at[(row.workspace_id, row.chat_id)] = until
        row.attempts -= 1  # not the message's fault
        row.status, row.next_attempt_at = "pending", until
    elif error.temporary and row.attempts < MAX_ATTEMPTS:
        row.status, row.next_attempt_at = "pending", now + timedelta(seconds=WAIT[row.attempts - 1])
    else:
        row.status = "failed"
    if error.kind == "blocked" and row.user_id:
        account = db.scalar(select(TelegramAccount).where(TelegramAccount.user_id == row.user_id))
        if account:
            account.blocked_at = now
    if error.kind == "token":
        settings.last_error = error.message
