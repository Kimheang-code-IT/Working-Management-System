"""Attendance QR codes: a signed statement "station X of workspace Y, valid until Z". Holds nothing about people."""

import base64
import binascii
import hashlib
import hmac
import struct
import time
import uuid
from dataclasses import dataclass

from app.core.config import get_settings
from app.core.errors import ApiError
from app.models import AttendanceStation

STATIC, DYNAMIC, DISPLAY = 1, 2, 3  # printed code, code on a screen, link that opens the screen
_BODY = struct.Struct(">B16s16sIQ")
_SIGNATURE_BYTES = 16


@dataclass
class Code:
    kind: int
    workspace_id: uuid.UUID
    station_id: uuid.UUID
    version: int
    expires: int  # unix seconds, 0 = does not expire


def _signature(body: bytes) -> bytes:
    # A key of its own, so a code can never be mistaken for another signed value of the app.
    key = hmac.new(get_settings().secret_key.encode(), b"attendance-qr-v1", hashlib.sha256).digest()
    return hmac.new(key, body, hashlib.sha256).digest()[:_SIGNATURE_BYTES]


def issue(station: AttendanceStation, kind: int, expires: int = 0) -> str:
    body = _BODY.pack(kind, station.workspace_id.bytes, station.id.bytes, station.key_version, expires)
    return base64.urlsafe_b64encode(body + _signature(body)).decode().rstrip("=")


def read(text: str) -> Code:
    """The code's content once its signature is proven. The caller still checks station, version and expiry."""
    unknown = ApiError(422, "qr_invalid", "This isn't an attendance QR code.")
    try:
        raw = base64.b64decode(text + "=" * (-len(text) % 4), altchars=b"-_", validate=True)
    except (binascii.Error, ValueError):
        raise unknown from None
    body, signature = raw[: _BODY.size], raw[_BODY.size :]
    if len(body) != _BODY.size or not hmac.compare_digest(signature, _signature(body)):
        raise unknown
    kind, workspace, station, version, expires = _BODY.unpack(body)
    return Code(kind, uuid.UUID(bytes=workspace), uuid.UUID(bytes=station), version, expires)


def expired(code: Code) -> bool:
    return bool(code.expires) and time.time() >= code.expires
