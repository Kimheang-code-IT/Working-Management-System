"""The background process: backups, restores, their schedule, reminders and Telegram delivery.

    python -m app.worker

One worker is enough and only one is ever active; a second one waits and takes over when the first stops.
"""

import logging
import os
import signal
import socket
import threading
import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from app.core import crypto
from app.core.crypto import BadArchive, NoKey
from app.core.db import SessionLocal
from app.core.errors import ApiError
from app.models import AuditLog, Workspace
from app.services import backup as backups
from app.services import ops, pg, reminders, storage, telegram, telegram_link
from app.services import restore as restores
from app.services.backup import BackupError

log = logging.getLogger("wms.worker")

TRIES = 3  # for an automatic backup
RETRY_AFTER = timedelta(minutes=10)
SHOWN = (BackupError, BadArchive, NoKey, pg.PgError)


# ── Backup jobs ─────────────────────────────────────────────────────────────


def run_job(job: dict[str, Any]) -> bool:
    """Runs one job to its end. Whatever happens, its result is recorded and nothing half-done stays behind."""
    ops.set_job(job["id"], status="running")
    last = ""

    def step(phase: str, progress: int) -> None:
        nonlocal last
        ops.set_job(job["id"], phase=phase, progress=progress)
        if phase != last:
            ops.log(job["id"], f"Step: {phase}")
            last = phase

    work = {"backup": do_backup, "check": do_check, "restore": do_restore, "undo": do_restore}[job["kind"]]
    try:
        result = work(job, step)
    except Exception as error:
        if not isinstance(error, SHOWN):
            log.exception("Job %s failed", job["id"])
        finish(job, str(error) if isinstance(error, SHOWN) else "Something went wrong. See the server log.", {})
        return False
    finish(job, None, result)
    return True


def do_backup(job: dict[str, Any], step) -> dict[str, Any]:
    row = ops.backup(job["backup_id"])
    ops.set_backup(row["id"], status="running")
    info = backups.make(row, job["id"], step)
    size = backups.archive_path(row).stat().st_size
    status = "incomplete" if info["problem_count"] else "completed"
    ops.set_backup(row["id"], status=status, finished_at=ops.now(), size_bytes=size, info=info, checked_at=ops.now())
    if job["data"].get("offsite"):
        step("offsite", 90)
        try:
            backups.copy_offsite(row)
            ops.set_backup(row["id"], offsite="copied")
        except (BackupError, OSError) as error:
            message = str(error) if isinstance(error, BackupError) else "The off-server copy failed."
            ops.set_backup(row["id"], offsite="failed", error=message)
            ops.log(job["id"], message)
            tell("system.alert", f"offsite:{job['id']}", {"message": message})
    try:
        for name in backups.apply_retention():
            ops.log(job["id"], f"Deleted by the retention period: {name}")
    except Exception:  # the backup itself is fine
        log.exception("Retention failed")
        ops.log(job["id"], "Old backups could not be deleted.")
    return {}


def do_check(job: dict[str, Any], step) -> dict[str, Any]:
    row = ops.backup(job["backup_id"])
    step("checking", 20)
    manifest = backups.inspect(backups.archive_path(row))
    info = backups.summary(manifest) | {"incompatible": backups.incompatible(manifest)}
    status = "incomplete" if info["problem_count"] else "completed"
    ops.set_backup(row["id"], status=status, kind=manifest["kind"], info=info, checked_at=ops.now(), error=None)
    return {}


def do_restore(job: dict[str, Any], step) -> dict[str, Any]:
    result = (restores.restore if job["kind"] == "restore" else restores.undo)(job, step)
    restores.keep_replaced(job)
    return result


def finish(job: dict[str, Any], error: str | None, result: dict[str, Any]) -> None:
    replacing, row = job["kind"] in ("restore", "undo"), job["backup_id"] and ops.backup(job["backup_id"])
    if replacing and error:
        try:
            if restores.switched(job) and (ops.get("kept") or {}).get("job_id") != job["id"]:
                # The new database is live but unusable: put the old one back.
                staging, before = restores.names(job["id"])
                restores.switch(before, staging)
        except Exception:
            log.exception("Could not switch back after job %s", job["id"])
            error += " The previous database could not be put back by itself; see docs/backup-restore.md."
    try:
        restores.clean_up(job)
    except Exception:
        log.exception("Could not clean up after job %s", job["id"])
    if error:
        ops.log(job["id"], error)
    if row and error and job["kind"] in ("backup", "check"):
        # An uploaded file that fails its first check is worthless; one from the history only failed this check.
        if row["type"] == "uploaded" and not row["checked_at"]:
            backups.archive_path(row).unlink(missing_ok=True)
            ops.set_backup(row["id"], status="failed", error=error, finished_at=ops.now())
        elif job["kind"] == "backup":
            ops.set_backup(row["id"], status="failed", error=error, finished_at=ops.now())
        else:
            ops.set_backup(row["id"], status="damaged", error=error, checked_at=ops.now())
    data = {**job["data"], **result}
    status = "failed" if error else "succeeded"
    ops.set_job(job["id"], status=status, error=error, finished_at=ops.now(), data=data, progress=100)
    if replacing:
        ops.put("maintenance", False)
        record_restore(job, row, error)
    if job["kind"] == "check":
        return
    name = row["name"] if row else "the database before the last restore"
    size = f"{((row or {}).get('size_bytes') or 0) / 1e6:.1f} MB"
    event = f"{'restore' if replacing else 'backup'}.{'failed' if error else 'succeeded'}"
    tell(event, job["id"], {"name": name, "size": size, "error": error or ""})


def tell(event: str, key: str, values: dict[str, Any]) -> None:
    try:
        with SessionLocal() as db:
            telegram.publish_system(db, event, key, values)
            db.commit()
    except Exception:  # the database may be the very thing that failed
        log.warning("Could not queue %s", event)


def record_restore(job: dict[str, Any], row: dict[str, Any] | None, error: str | None) -> None:
    """Into the database that is live now: the request itself was recorded in the one that was replaced."""
    workspace_id = job["data"].get("workspace_id")
    try:
        with SessionLocal() as db:
            if not workspace_id or not db.get(Workspace, uuid.UUID(workspace_id)):
                return
            entry = {"action": "restore" if job["kind"] == "restore" else "undo_restore", "entity_type": "backup"}
            label = (row["name"] if row else "Previous database") + (" (failed)" if error else "")
            db.add(
                AuditLog(
                    workspace_id=uuid.UUID(workspace_id),
                    actor_name=job["created_by"][:80],
                    entity_id=job["id"],
                    entity_label=label[:200],
                    reason=error and error[:500],
                    **entry,
                )
            )
            db.commit()
    except Exception:
        log.exception("Could not record job %s in the audit history", job["id"])


def recover() -> None:
    """After a crash: finish a restore that already switched databases, and fail everything else that was running."""
    job = ops.active()
    if job and job["status"] == "running":
        log.warning("Job %s (%s) was interrupted", job["id"], job["kind"])
        if job["kind"] in ("restore", "undo") and restores.switched(job):
            restores.keep_replaced(job)
            ops.log(job["id"], "The server stopped after the switch; finished on the next start.")
            finish(job, None, {})
        else:
            finish(job, "The server stopped while this was running.", {})
            if job["data"].get("scheduled"):
                retry_later(job)
        for row in ops.backups(status="running")[0]:
            ops.set_backup(row["id"], status="failed", error="The server stopped while this was running.")
    elif not job and ops.get("maintenance"):
        ops.put("maintenance", False)


def retry_later(job: dict[str, Any]) -> None:
    attempt = job["data"].get("attempt", 1)
    if attempt < TRIES:
        ops.put("retry", {"at": (datetime.now(UTC) + RETRY_AFTER).isoformat(), "attempt": attempt + 1})


def plan_backups(now: datetime | None = None) -> None:
    """Starts the automatic backup when it is due. A time that passed while the server was off is caught up once."""
    now, plan = now or datetime.now(UTC), backups.schedule()
    if not plan["enabled"] or ops.active():
        return
    retry, due, attempt = ops.get("retry"), ops.get("next_run"), 1
    if retry and datetime.fromisoformat(retry["at"]) <= now:
        attempt = retry["attempt"]
    elif not due or datetime.fromisoformat(due) > now:
        return
    kind = "full" if plan["include_documents"] else "database"
    row = ops.add_backup("automatic", kind, "Schedule")
    try:
        ops.start("backup", "Schedule", new_backup=row, offsite=plan["offsite"], scheduled=True, attempt=attempt)
    except ApiError:
        return  # someone was faster; the next round tries again
    ops.put("retry", None)
    if due and datetime.fromisoformat(due) <= now:
        following = backups.next_run(plan, now)
        ops.put("next_run", following and following.isoformat())


# ── The process ─────────────────────────────────────────────────────────────


class Worker:
    def __init__(self) -> None:
        self.holder = f"{socket.gethostname()}:{os.getpid()}:{uuid.uuid4().hex[:6]}"
        self.stop = threading.Event()

    def keep_lease(self) -> None:
        while not self.stop.wait(5):
            try:
                if not ops.hold_lease(self.holder):
                    log.error("Another worker took over")
                    os._exit(1)
            except Exception:
                log.exception("Could not renew the lease")

    def jobs(self) -> None:
        tidied = 0.0
        while not self.stop.wait(1):
            try:
                plan_backups()
                job = ops.active()
                if job and job["status"] == "queued":
                    if not run_job(job) and job["data"].get("scheduled"):
                        retry_later(job)
                elif not job and time.monotonic() - tidied > 3600:
                    storage.purge()
                    restores.expire_replaced()
                    tidied = time.monotonic()
            except Exception:
                log.exception("Backup loop")
                self.stop.wait(10)

    def messages(self) -> None:
        reminded = 0.0
        while not self.stop.wait(1):
            if ops.maintenance():
                continue
            try:
                with SessionLocal() as db:
                    if time.monotonic() - reminded > 60:
                        reminded = time.monotonic()
                        reminders.run(db)
                    telegram_link.collect(db)
                    telegram.deliver(db)
            except Exception as error:
                # The database is away for a moment, for example while it is being replaced.
                log.warning("Message loop: %s", type(error).__name__)
                self.stop.wait(5)

    def run(self) -> None:
        for name in (signal.SIGTERM, signal.SIGINT):
            signal.signal(name, lambda *_: self.stop.set())
        waiting = False
        while not ops.hold_lease(self.holder):
            if not waiting:
                log.info("Another worker is active; waiting")
                waiting = True
            if self.stop.wait(5):
                return
        log.info("Worker started")
        if not crypto.available():
            log.warning("WMS_ENCRYPTION_KEY is not set: backups and Telegram are unavailable")
        threading.Thread(target=self.keep_lease, daemon=True).start()
        while True:
            try:
                recover()
                break
            except Exception:
                log.exception("Could not recover; trying again")
                if self.stop.wait(5):
                    return
        # Not waited for: a stopped backup is recorded as failed at the next start and made again.
        threading.Thread(target=self.jobs, daemon=True).start()
        sender = threading.Thread(target=self.messages, daemon=True)
        sender.start()
        self.stop.wait()
        sender.join(timeout=25)
        ops.release_lease(self.holder)
        log.info("Worker stopped")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    Worker().run()
