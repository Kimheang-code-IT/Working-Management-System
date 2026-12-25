"""Encryption with WMS_ENCRYPTION_KEY: short secrets in the database and whole backup archives.

Every purpose gets its own key, so a value of one kind can never be read as another. AES-GCM also proves that nothing
was changed: an archive only opens when it was made with this key, which is what makes it safe to restore.
"""

import base64
import hashlib
import json
import os
import struct
from typing import Any, BinaryIO

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.hashes import SHA256
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app.core.config import get_settings


class NoKey(Exception):
    """WMS_ENCRYPTION_KEY isn't set."""


class BadArchive(Exception):
    """Not one of our archives, damaged, or made with another key. The message can be shown to people."""


def available() -> bool:
    return bool(get_settings().encryption_key)


def _key(purpose: bytes, salt: bytes = b"") -> bytes:
    secret = get_settings().encryption_key
    if not secret:
        raise NoKey("WMS_ENCRYPTION_KEY is not set on the server.")
    return HKDF(SHA256(), 32, salt or None, b"wms:" + purpose).derive(secret.encode())


def key_id() -> str:
    """Tells which key an archive needs, without revealing it."""
    return hashlib.sha256(_key(b"key-id")).hexdigest()[:12]


def seal(value: str, purpose: str) -> str:
    nonce = os.urandom(12)
    return base64.b64encode(nonce + AESGCM(_key(purpose.encode())).encrypt(nonce, value.encode(), None)).decode()


def unseal(value: str, purpose: str) -> str | None:
    """None when it was sealed with another key, for example after restoring onto a server with a new one."""
    raw = base64.b64decode(value)
    try:
        return AESGCM(_key(purpose.encode())).decrypt(raw[:12], raw[12:], None).decode()
    except InvalidTag:
        return None


# ── Archives ────────────────────────────────────────────────────────────────
#
# magic | header length | header (readable JSON) | chunks of: last? (1 byte) | length (4) | ciphertext
# The nonce holds the chunk's number and whether it is the last one, so chunks can't be dropped, repeated or reordered.

MAGIC = b"WMSBACKUP1\n"
CHUNK = 1 << 20
_FRAME = struct.Struct(">BI")


def _nonce(number: int, last: bool) -> bytes:
    return number.to_bytes(11, "big") + bytes([last])


class ArchiveWriter:
    """A file-like object that encrypts what is written to it."""

    def __init__(self, out: BinaryIO, info: dict[str, Any]):
        salt = os.urandom(32)
        header = json.dumps({**info, "key": key_id(), "salt": salt.hex()}).encode()
        self._out, self._aad, self._number, self._buffer = out, hashlib.sha256(header).digest(), 0, bytearray()
        self._cipher = AESGCM(_key(b"backup", salt))
        out.write(MAGIC + struct.pack(">I", len(header)) + header)

    def write(self, data: bytes) -> int:
        self._buffer += data
        while len(self._buffer) > CHUNK:
            self._put(bytes(self._buffer[:CHUNK]), False)
            del self._buffer[:CHUNK]
        return len(data)

    def close(self) -> None:
        self._put(bytes(self._buffer), True)
        self._buffer.clear()

    def _put(self, data: bytes, last: bool) -> None:
        sealed = self._cipher.encrypt(_nonce(self._number, last), data, self._aad)
        self._out.write(_FRAME.pack(last, len(sealed)) + sealed)
        self._number += 1


def read_header(source: BinaryIO) -> tuple[dict[str, Any], bytes]:
    foreign = BadArchive("This isn't a backup of the Work Management System.")
    if source.read(len(MAGIC)) != MAGIC:
        raise foreign
    size = source.read(4)
    length = struct.unpack(">I", size)[0] if len(size) == 4 else 0
    if not 0 < length <= 65536:
        raise foreign
    raw = source.read(length)
    try:
        header = json.loads(raw)
        bytes.fromhex(header["salt"])
    except (ValueError, KeyError, TypeError):
        raise foreign from None
    return header, raw


class ArchiveReader:
    """A file-like object that gives back the content, or raises BadArchive at the first wrong byte."""

    def __init__(self, source: BinaryIO):
        self.header, raw = read_header(source)
        if self.header.get("key") != key_id():
            raise BadArchive("This backup was made with another encryption key.")
        self._source, self._aad = source, hashlib.sha256(raw).digest()
        self._cipher = AESGCM(_key(b"backup", bytes.fromhex(self.header["salt"])))
        self._number, self._last, self._buffer = 0, False, bytearray()

    def read(self, size: int) -> bytes:
        while len(self._buffer) < size and not self._last:
            self._fill()
        data = bytes(self._buffer[:size])
        del self._buffer[:size]
        return data

    def finish(self) -> None:
        """Reads to the end, so a shortened or extended file is noticed too."""
        while not self._last:
            self._buffer.clear()
            self._fill()
        if self._source.read(1):
            raise BadArchive("The backup is damaged: there is unexpected data at the end.")

    def _fill(self) -> None:
        frame = self._source.read(_FRAME.size)
        if len(frame) != _FRAME.size:
            raise BadArchive("The backup is incomplete.")
        last, length = _FRAME.unpack(frame)
        if last > 1 or not 16 <= length <= CHUNK + 16:
            raise BadArchive("The backup is damaged.")
        sealed = self._source.read(length)
        try:
            self._buffer += self._cipher.decrypt(_nonce(self._number, bool(last)), sealed, self._aad)
        except InvalidTag:
            raise BadArchive("The backup is damaged or was changed.") from None
        self._number, self._last = self._number + 1, bool(last)
