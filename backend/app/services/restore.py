"""Replacing the database with a backup, and undoing that.

The backup is first restored next to the live database and checked there, while everybody keeps working. Only then
maintenance starts: a safety backup is made, missing files are added and the two databases swap names in one
transaction. The replaced database stays for a few days, so the restore can be undone.
"""

import logging
import shutil
import time
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import NullPool, create_engine
from sqlalchemy.orm import Session

from app.core import permissions
from app.core.config import get_settings
from app.core.db import engine
from app.services import backup as backups
from app.services import ops, pg, storage
from app.services.backup import DUMP, BackupError

log = logging.getLogger("wms.restore")

Step = Callable[[str, int], None]
DRAIN = 30  # seconds that running requests get to finish


def names(job_id: str) -> tuple[str, str]:
    """The database being prepared, and the name the replaced one gets."""
    live, short = pg.live_name(), job_id[:8]
    return f"{live}_restore_{short}", f"{live}_before_{short}"


def restore(job: dict[str, Any], step: Step) -> dict[str, Any]:
    backup = ops.backup(job["backup_id"])
    path = backup and backups.archive_path(backup)
    if not backup or not path.is_file():
        raise BackupError("The backup file is missing.")
    work, (staging, before) = backups.work_folder(job["id"]), names(job["id"])
    if storage.free_bytes(ops.folder()) < 2 * path.stat().st_size + (100 << 20):
        raise BackupError("There isn't enough free space to unpack the backup.")

    step("checking", 5)
    manifest = backups.inspect(path, work / DUMP, work / "files")
    reason = backups.incompatible(manifest)
    if reason:
        raise BackupError(reason)

    step("restoring", 25)
    pg.create(staging)
    options = ["--exit-on-error", "--single-transaction", "--no-owner", "--no-privileges"]
    pg.run("pg_restore", *options, str(work / DUMP), database=staging)
    step("verifying", 45)
    with pg.connect(staging) as con:
        if pg.count_rows(con, backups.NOT_SAVED) != manifest["tables"]:
            raise BackupError("The restored records don't match the backup.")
    prepare(staging)
    missing = missing_files(staging, set(manifest["files"]))
    if missing:
        ops.log(job["id"], f"{missing} documents have no file, neither in the backup nor on this server.")

    enter_maintenance()
    safety = safety_backup(job, step)
    step("switching", 85)
    for key in manifest["files"]:
        put_back(key, work / "files", manifest["files"][key]["sha256"])
    switch(staging, before)
    step("finishing", 95)
    with pg.connect() as con:
        if pg.revision(con) not in pg.known_revisions():
            raise BackupError("The restored database could not be read.")
    return {"safety_id": safety["id"], "missing_files": missing, "records": sum(manifest["tables"].values())}


def undo(job: dict[str, Any], step: Step) -> dict[str, Any]:
    """Brings back the database that an earlier restore replaced."""
    kept = ops.get("kept") or {}
    if kept.get("job_id") != job["data"]["restore_id"] or not pg.exists(kept["database"]):
        raise BackupError("The database from before this restore is no longer available.")
    step("checking", 10)
    prepare(kept["database"])
    enter_maintenance()
    safety = safety_backup(job, step)
    step("switching", 85)
    switch(kept["database"], names(job["id"])[1])
    return {"safety_id": safety["id"]}


def enter_maintenance() -> None:
    """Closes the app and lets what already started come to an end, so nothing is saved after the safety backup."""
    ops.put("maintenance", True)
    time.sleep(1)  # requests that got in just before
    others = """FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()
        AND backend_type = 'client backend' AND state <> 'idle'"""
    with pg.connect(autocommit=True) as con:
        until = time.monotonic() + DRAIN
        while con.execute(f"SELECT count(*) {others}").fetchone()[0]:
            if time.monotonic() > until:
                con.execute(f"SELECT pg_terminate_backend(pid) {others}")
                return
            time.sleep(0.25)


def safety_backup(job: dict[str, Any], step: Step) -> dict[str, Any]:
    """Mandatory: without it nothing is replaced."""
    step("safety", 55)
    row = ops.add_backup("safety", "full", job["created_by"], status="running", for_job=job["id"])
    ops.insert_backup(row)
    try:
        info = backups.make(row, job["id"] + "-safety", lambda phase, progress: step("safety", 55 + progress // 4))
    except Exception:
        ops.set_backup(row["id"], status="failed", finished_at=ops.now(), error="The safety backup failed.")
        raise
    size = backups.archive_path(row).stat().st_size
    status = "incomplete" if info["problem_count"] else "completed"
    ops.set_backup(row["id"], status=status, finished_at=ops.now(), size_bytes=size, info={**row["info"], **info})
    ops.log(job["id"], f"Safety backup {row['name']} made.")
    return row


def switch(new: str, keep_as: str) -> None:
    engine.dispose()
    pg.switch(new, keep_as)
    engine.dispose()


def prepare(database: str) -> None:
    """Brings a copy up to date, and removes what must not come back to life with it: sign-ins, half-sent messages and
    links that wait for an answer."""
    pg.migrate(database)
    copy = create_engine(pg.url_of(database), poolclass=NullPool)
    with Session(copy) as db:
        permissions.sync(db)
        db.commit()
    with pg.connect(database) as con:
        con.execute("DELETE FROM sessions")
        con.execute("DELETE FROM telegram_link_codes")
        con.execute(
            "UPDATE telegram_outbox SET status = 'cancelled', error = 'Cancelled by a restore.' "
            "WHERE status IN ('pending', 'sending')"
        )


def missing_files(database: str, included: set[str]) -> int:
    with pg.connect(database) as con:
        keys = [k for (k,) in con.execute("SELECT storage_key FROM documents")]
    return sum(k not in included and not (storage.valid_key(k) and storage.find(k)) for k in keys)


def put_back(key: str, source_root, sha256: str) -> None:
    """Adds a file. One that is already there and unchanged is left alone."""
    live = storage.path_of(key)
    if live.is_file() and backups._sha256(live) == sha256:
        return
    with storage.path_of(key, source_root).open("rb") as source:
        storage.write(key, storage.read_chunks(source))


# ── After the job, or after a crash ─────────────────────────────────────────


def switched(job: dict[str, Any]) -> bool:
    """Whether the databases changed places. PostgreSQL knows, even when the worker died in between."""
    return pg.exists(names(job["id"])[1])


def keep_replaced(job: dict[str, Any]) -> None:
    """The replaced database can be brought back for a while. An older one is no longer needed."""
    old = ops.get("kept") or {}
    before = names(job["id"])[1]
    ops.put("kept", {"job_id": job["id"], "database": before, "at": ops.now()})
    if old and old["database"] != before:
        try:
            pg.drop_copy(old["database"])
        except Exception:  # the restore itself worked
            log.warning("The old copy %s could not be dropped", old["database"])


def expire_replaced() -> None:
    kept = ops.get("kept")
    if kept and datetime.fromisoformat(kept["at"]) < datetime.now(UTC) - timedelta(days=get_settings().rollback_days):
        pg.drop_copy(kept["database"])
        ops.put("kept", None)


def can_undo(job: dict[str, Any]) -> bool:
    kept = ops.get("kept") or {}
    return job["kind"] in ("restore", "undo") and job["status"] == "succeeded" and kept.get("job_id") == job["id"]


def clean_up(job: dict[str, Any]) -> None:
    """Leaves nothing half-done behind, whatever went wrong."""
    if job["kind"] == "restore":
        pg.drop_copy(names(job["id"])[0])
    for folder in (job["id"], job["id"] + "-safety"):
        shutil.rmtree(ops.folder() / "work" / folder, ignore_errors=True)
