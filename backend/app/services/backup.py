"""Making, checking and tidying up backups. Restoring is in restore.py; both run in the worker.

An archive is an encrypted tar with, in this order: database.dump (pg_dump custom format), files/<storage key> and
manifest.json with the checksum of everything before it.
"""

import calendar
import hashlib
import io
import json
import logging
import os
import shutil
import tarfile
from collections.abc import Callable
from datetime import UTC, datetime, time, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from psycopg import IsolationLevel

from app.core import crypto
from app.core.config import get_settings
from app.core.crypto import BadArchive
from app.services import ops, pg, storage

log = logging.getLogger("wms.backup")

FORMAT = 1
SUFFIX = ".wmsbackup"
DUMP, MANIFEST, FILES = "database.dump", "manifest.json", "files/"
# Sign-ins are personal to a moment: after a restore everybody signs in again.
NOT_SAVED = ("sessions", "login_attempts")
KIND_LABEL = {"full": "Full system", "database": "Database only"}


class BackupError(Exception):
    """The message can be shown to people."""


def archive_path(backup: dict[str, Any], root: Path | None = None) -> Path:
    return (root or ops.folder()) / (backup["name"] + SUFFIX)


def work_folder(job_id: str) -> Path:
    path = ops.folder() / "work" / job_id
    path.mkdir(parents=True, exist_ok=True, mode=0o700)
    return path


# ── Making ──────────────────────────────────────────────────────────────────


class _Hashing:
    """Reads a file for tarfile and remembers its checksum."""

    def __init__(self, source):
        self.source, self.digest = source, hashlib.sha256()

    def read(self, size: int = -1) -> bytes:
        data = self.source.read(size)
        self.digest.update(data)
        return data


def make(backup: dict[str, Any], job_id: str, step: Callable[[str, int], None]) -> dict[str, Any]:
    """Writes the archive and reads it back. Returns what is worth knowing about it."""
    if not crypto.available():
        raise BackupError("WMS_ENCRYPTION_KEY is not set on the server.")
    work, target = work_folder(job_id), archive_path(backup)
    part, full = target.with_name(target.name + ".part"), backup["kind"] == "full"
    manifest: dict[str, Any] = {"format": FORMAT, "created_at": ops.now(), "kind": backup["kind"], "problems": []}
    manifest["name"] = backup["name"]
    try:
        step("database", 5)
        # Everything is read in one snapshot, so the list of files belongs to exactly this database.
        with pg.connect() as con:
            con.isolation_level, con.read_only = IsolationLevel.REPEATABLE_READ, True
            pg.check_tools(con)
            snapshot = con.execute("SELECT pg_export_snapshot()").fetchone()[0]
            size = con.execute("SELECT pg_database_size(current_database())").fetchone()[0]
            files = con.execute("SELECT storage_key, sha256, size_bytes FROM documents ORDER BY 1").fetchall()
            files = files if full else []
            if storage.free_bytes(ops.folder()) < 2 * size + sum(f[2] for f in files) + (100 << 20):
                raise BackupError("There isn't enough free space for a backup.")
            manifest["postgres"], manifest["revision"] = pg.server_major(con), pg.revision(con)
            manifest["tables"] = pg.count_rows(con, NOT_SAVED)
            skip = [f"--exclude-table-data={t}" for t in NOT_SAVED]
            options = ["--format=custom", "--no-owner", "--no-privileges", f"--snapshot={snapshot}", *skip]
            pg.run("pg_dump", *options, f"--file={work / DUMP}", database=pg.live_name())
        step("files", 35)
        header = {"format": FORMAT, "name": backup["name"], "kind": backup["kind"]}
        with part.open("wb") as out:
            os.chmod(part, 0o600)
            writer = crypto.ArchiveWriter(out, header)
            with tarfile.open(fileobj=writer, mode="w|") as tar:
                manifest["dump"] = _add(tar, DUMP, work / DUMP)
                (work / DUMP).unlink()
                manifest["files"] = {}
                for number, (key, sha256, _) in enumerate(files):
                    path = storage.find(key) if storage.valid_key(key) else None
                    added = path and _add(tar, FILES + key, path)
                    if added:
                        manifest["files"][key] = added
                    if not added or added["sha256"] != sha256:
                        problem = "is missing" if not added else "was changed on disk"
                        manifest["problems"].append(f"The file {key} {problem}.")
                    if number % 50 == 0:
                        step("files", 35 + 40 * number // len(files))
                body = json.dumps(manifest).encode()
                info = tarfile.TarInfo(MANIFEST)
                info.size = len(body)
                tar.addfile(info, io.BytesIO(body))
            writer.close()
            out.flush()
            os.fsync(out.fileno())
        step("checking", 78)
        inspect(part)
        os.replace(part, target)
    finally:
        part.unlink(missing_ok=True)
        shutil.rmtree(work, ignore_errors=True)
    return summary(manifest)


def _add(tar: tarfile.TarFile, name: str, path: Path) -> dict[str, Any]:
    info = tarfile.TarInfo(name)
    info.size = path.stat().st_size
    with path.open("rb") as source:
        hashing = _Hashing(source)
        tar.addfile(info, hashing)
    return {"size": info.size, "sha256": hashing.digest.hexdigest()}


def summary(manifest: dict[str, Any]) -> dict[str, Any]:
    """The manifest without its long lists, for the history and the restore dialog."""
    files, problems = manifest["files"], manifest["problems"]
    keys = ("format", "created_at", "kind", "postgres", "revision")
    return {k: manifest[k] for k in keys} | {
        "files": len(files),
        "files_bytes": sum(f["size"] for f in files.values()),
        "records": sum(manifest["tables"].values()),
        "problem_count": len(problems),
        "problems": problems[:20],
    }


def copy_offsite(backup: dict[str, Any]) -> None:
    """A second, equally encrypted copy, usually on a mounted network share."""
    root = get_settings().backup_offsite_dir
    if not root:
        raise BackupError("No off-server folder is set up (WMS_BACKUP_OFFSITE_DIR).")
    source, target = archive_path(backup), archive_path(backup, root)
    part = target.with_name(target.name + ".part")
    try:
        shutil.copyfile(source, part)
        if _sha256(source) != _sha256(part):
            raise BackupError("The off-server copy doesn't match the original.")
        os.replace(part, target)
    except OSError as error:
        raise BackupError(f"The off-server copy failed: {error.strerror or 'the folder is not reachable'}.") from None
    finally:
        try:
            part.unlink(missing_ok=True)
        except OSError:
            pass


def _sha256(path: Path) -> str:
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


# ── Checking ────────────────────────────────────────────────────────────────


def inspect(path: Path, dump_to: Path | None = None, files_to: Path | None = None) -> dict[str, Any]:
    """Reads a whole archive and proves every checksum. Only known names are accepted, and only plain files; contents
    are written when a place is given for them."""
    limit = get_settings().max_backup_mb << 20
    found: dict[str, dict[str, Any]] = {}
    manifest = None
    damaged = BadArchive("The contents of the backup are not as expected.")
    with path.open("rb") as raw:
        reader = crypto.ArchiveReader(raw)
        try:
            with tarfile.open(fileobj=reader, mode="r|") as tar:
                for member in tar:
                    name, target = member.name, None
                    if not member.isreg() or name in found or manifest is not None:
                        raise damaged
                    limit -= member.size
                    if limit < 0:
                        raise BadArchive("The backup is larger than this server allows (WMS_MAX_BACKUP_MB).")
                    source = tar.extractfile(member)
                    if name == MANIFEST:
                        if member.size > 256 << 20:
                            raise damaged
                        manifest = json.loads(source.read())
                        continue
                    if name == DUMP:
                        target = dump_to
                    elif name.startswith(FILES) and storage.valid_key(name.removeprefix(FILES)):
                        target = files_to and storage.path_of(name.removeprefix(FILES), files_to)
                    else:
                        raise damaged
                    found[name] = _take(source, target)
        except (tarfile.TarError, ValueError, EOFError):
            raise damaged from None
        reader.finish()
    if not manifest:
        raise damaged
    if manifest.get("format") != FORMAT:
        raise BadArchive("This backup was made by a newer version of the app.")
    expected = {DUMP: manifest["dump"], **{FILES + k: v for k, v in manifest["files"].items()}}
    if found != expected:
        raise BadArchive("The checksums in the backup don't match its contents.")
    return manifest


def _take(source, target: Path | None) -> dict[str, Any]:
    digest, size, out = hashlib.sha256(), 0, None
    if target:
        target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        out = target.open("wb")
    try:
        for chunk in storage.read_chunks(source):
            digest.update(chunk)
            size += len(chunk)
            if out:
                out.write(chunk)
    finally:
        if out:
            out.close()
    return {"size": size, "sha256": digest.hexdigest()}


def incompatible(manifest: dict[str, Any]) -> str | None:
    """Why this server can't restore it, or None. Works on a manifest and on its summary."""
    if manifest["revision"] not in pg.known_revisions():
        return "This backup was made by a newer version of the app. Update the app first."
    with pg.connect() as con:
        pg.check_tools(con)
        if manifest["postgres"] > pg.server_major(con):
            return f"This backup needs PostgreSQL {manifest['postgres']} or newer."
    return None


# ── Schedule and retention ──────────────────────────────────────────────────

DEFAULTS = {
    "enabled": False, "frequency": "daily", "weekday": 1, "day": 1, "time": "01:00", "timezone": "Asia/Phnom_Penh",
    "retention_days": 30, "include_documents": True, "offsite": False,
}  # fmt: skip


def schedule() -> dict[str, Any]:
    return {**DEFAULTS, **(ops.get("schedule") or {})}


def next_run(plan: dict[str, Any], after: datetime) -> datetime | None:
    """The first planned moment later than `after`. The 31st means the last day in shorter months."""
    if not plan["enabled"]:
        return None
    zone, at = ZoneInfo(plan["timezone"]), time.fromisoformat(plan["time"])
    day = after.astimezone(zone).date()
    for _ in range(63):
        last = calendar.monthrange(day.year, day.month)[1]
        fits = (
            plan["frequency"] == "daily"
            or (plan["frequency"] == "weekly" and day.isoweekday() == plan["weekday"])
            or (plan["frequency"] == "monthly" and day.day == min(plan["day"], last))
        )
        moment = datetime.combine(day, at, zone).astimezone(UTC)
        if fits and moment > after:
            return moment
        day += timedelta(days=1)
    return None


def save_schedule(plan: dict[str, Any]) -> None:
    ops.put("schedule", plan)
    following = next_run(plan, datetime.now(UTC))
    ops.put("next_run", following and following.isoformat())


def delete(backup: dict[str, Any]) -> None:
    """Removes an archive everywhere. The record goes last, so an interrupted deletion can be repeated."""
    archive_path(backup).unlink(missing_ok=True)
    if backup["offsite"] == "copied" and get_settings().backup_offsite_dir:
        try:
            archive_path(backup, get_settings().backup_offsite_dir).unlink(missing_ok=True)
        except OSError:
            log.warning("The off-server copy of %s could not be deleted", backup["name"])
    ops.remove_backup(backup["id"])


def apply_retention(now: datetime | None = None) -> list[str]:
    """Deletes automatic backups past their time, but never the newest good one. Others are only deleted by people."""
    limit = ((now or datetime.now(UTC)) - timedelta(days=schedule()["retention_days"])).isoformat()
    rows, _ = ops.backups(type="automatic")
    rows = [b for b in rows if b["status"] not in ("queued", "running")]
    newest = next((b["id"] for b in rows if b["status"] == "completed"), None)
    old = [b for b in rows if b["created_at"] < limit and b["id"] != newest]
    for b in old:
        delete(b)
    return [b["name"] for b in old]
