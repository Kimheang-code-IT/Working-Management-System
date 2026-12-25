"""Private file storage. Contents are written once under a unique key and never changed.

Because of that a backup only needs the list of keys from its database snapshot, and a restore only adds files. Deleted
files are set aside first and removed by the worker, which never does that during a backup.
"""

import hashlib
import os
import re
import shutil
import time
from collections.abc import Iterable
from pathlib import Path

from app.core.config import get_settings

KEY = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]*(?:[./][A-Za-z0-9_-]+)*")
DELETED = ".deleted"


def valid_key(key: str) -> bool:
    return len(key) <= 200 and KEY.fullmatch(key) is not None


def path_of(key: str, root: Path | None = None) -> Path:
    if not valid_key(key):
        raise ValueError("Not a storage key")
    return (root or get_settings().storage_dir).joinpath(*key.split("/"))


def write(key: str, chunks: Iterable[bytes]) -> tuple[int, str]:
    """Stores a file completely or not at all. Returns its size and SHA-256."""
    target = path_of(key)
    target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    part = target.with_name(target.name + ".part")
    size, digest = 0, hashlib.sha256()
    try:
        with part.open("wb") as out:
            for chunk in chunks:
                out.write(chunk)
                digest.update(chunk)
                size += len(chunk)
            out.flush()
            os.fsync(out.fileno())
        os.replace(part, target)
    finally:
        part.unlink(missing_ok=True)
    return size, digest.hexdigest()


def find(key: str) -> Path | None:
    """The file, also when it was deleted a moment ago."""
    for path in (path_of(key), path_of(key, get_settings().storage_dir / DELETED)):
        if path.is_file():
            return path
    return None


def delete(key: str) -> None:
    path = path_of(key)
    if path.is_file():
        aside = path_of(key, get_settings().storage_dir / DELETED)
        aside.parent.mkdir(parents=True, exist_ok=True)
        os.replace(path, aside)
        os.utime(aside)


def purge(hours: int = 24) -> int:
    """Really removes files that were deleted at least `hours` ago."""
    limit, count = time.time() - hours * 3600, 0
    for path in (get_settings().storage_dir / DELETED).rglob("*"):
        if path.is_file() and path.stat().st_mtime < limit:
            path.unlink()
            count += 1
    return count


def free_bytes(path: Path) -> int:
    path.mkdir(parents=True, exist_ok=True)
    return shutil.disk_usage(path).free


def read_chunks(source, size: int = 1 << 20) -> Iterable[bytes]:
    while chunk := source.read(size):
        yield chunk
