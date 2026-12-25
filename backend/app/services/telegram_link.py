"""Connecting a person's own Telegram account.

The app shows a link with a one-time code. Opening it makes the person's Telegram send that code to the bot, which
proves both sides. The worker only reads the bot's messages while such a code is waiting, so the server needs no public
address.
"""

import logging
import time
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.security import new_token, token_hash
from app.models import TelegramAccount, TelegramLinkCode, TelegramSettings
from app.services.telegram import TelegramError, both, call, send, token_of

log = logging.getLogger("wms.telegram")
VALID = timedelta(minutes=10)
EVERY = 3  # seconds between two looks

LINKED = ("Your account is linked. Messages for you arrive here.", "គណនីរបស់អ្នកត្រូវបានភ្ជាប់។ សារសម្រាប់អ្នកនឹងមកដល់ទីនេះ។")
WRONG = (
    "This link has expired. Create a new one in the settings of the app.",
    "តំណនេះបានផុតកំណត់។ សូមបង្កើតតំណថ្មីក្នុងការកំណត់របស់កម្មវិធី។",
)

_looked = 0.0


def new_link(db: Session, settings: TelegramSettings, user_id: uuid.UUID) -> tuple[str, datetime]:
    db.execute(
        delete(TelegramLinkCode).where(
            TelegramLinkCode.user_id == user_id, TelegramLinkCode.workspace_id == settings.workspace_id
        )
    )
    code, expires = new_token(), datetime.now(UTC) + VALID
    db.add(
        TelegramLinkCode(
            token_hash=token_hash(code), workspace_id=settings.workspace_id, user_id=user_id, expires_at=expires
        )
    )
    return f"https://t.me/{settings.bot_username}?start={code}", expires


def collect(db: Session, force: bool = False) -> None:
    """Looks for answers to open links."""
    global _looked
    if not force and time.monotonic() - _looked < EVERY:
        return
    _looked = time.monotonic()
    waiting = select(TelegramLinkCode.workspace_id).where(TelegramLinkCode.expires_at > func.now()).distinct()
    query = select(TelegramSettings).where(TelegramSettings.workspace_id.in_(waiting), TelegramSettings.enabled)
    for settings in db.scalars(query).all():
        try:
            token = token_of(settings)
            updates = call(token, "getUpdates", offset=settings.update_offset, timeout=0, allowed_updates=["message"])
        except TelegramError as error:
            settings.last_error = error.message
            db.commit()
            continue
        for item in updates:
            settings.update_offset = item["update_id"] + 1
            handle(db, settings, token, item.get("message") or {})
            db.commit()


def handle(db: Session, settings: TelegramSettings, token: str, message: dict) -> None:
    chat, words = message.get("chat") or {}, str(message.get("text") or "").split()
    # Groups can't be linked to a person.
    if chat.get("type") != "private" or len(words) != 2 or words[0] != "/start":
        return
    code = db.scalar(
        select(TelegramLinkCode).where(
            TelegramLinkCode.token_hash == token_hash(words[1]),
            TelegramLinkCode.workspace_id == settings.workspace_id,
            TelegramLinkCode.expires_at > func.now(),
        )
    )
    chat_id = str(chat["id"])
    if code:
        # One account per person and one person per account.
        db.execute(
            delete(TelegramAccount).where(
                TelegramAccount.workspace_id == settings.workspace_id,
                (TelegramAccount.user_id == code.user_id) | (TelegramAccount.chat_id == chat_id),
            )
        )
        name = str((message.get("from") or {}).get("username") or "")[:64] or None
        db.add(
            TelegramAccount(
                workspace_id=settings.workspace_id, user_id=code.user_id, chat_id=chat_id, username=name
            )
        )
        db.delete(code)
    try:
        send(token, chat_id, both(settings.language, *(LINKED if code else WRONG)))
    except TelegramError:
        log.info("The answer to a link could not be sent")
