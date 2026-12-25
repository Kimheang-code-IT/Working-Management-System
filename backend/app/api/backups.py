"""Settings > Backup & Restore. Every permission here also needs a system administrator (core/permissions.py).

The endpoints only read the operations record and queue jobs; the worker does the work.
"""

import os
import re
import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Annotated, Any, Literal
from zoneinfo import available_timezones

from fastapi import APIRouter, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import Field
from sqlalchemy import func, select

from app.core import crypto
from app.core.api import In, Pages, text
from app.core.config import get_settings
from app.core.deps import Ctx, allow
from app.core.errors import ApiError, conflict, invalid, not_found
from app.core.security import verify_password
from app.models import LoginAttempt
from app.schemas import TimeText
from app.services import backup as backups
from app.services import ops, storage
from app.services import restore as restores
from app.services.audit import audit

router = APIRouter(tags=["backups"])

View = Annotated[Ctx, allow("backups.view")]
Create = Annotated[Ctx, allow("backups.create")]
Download = Annotated[Ctx, allow("backups.download")]
Delete = Annotated[Ctx, allow("backups.delete")]
Restore = Annotated[Ctx, allow("backups.restore")]
Manage = Annotated[Ctx, allow("backups.manage")]

READY = ("completed", "incomplete")


def backup_out(b: dict[str, Any]) -> dict[str, Any]:
    keys = ("id", "name", "type", "kind", "status", "size_bytes", "created_at", "finished_at", "created_by", "error")
    return {**{k: b[k] for k in keys}, "offsite": b["offsite"], "checked_at": b["checked_at"], "info": b["info"]}


def job_out(j: dict[str, Any]) -> dict[str, Any]:
    b = j["backup_id"] and ops.backup(j["backup_id"])
    keys = ("id", "kind", "backup_id", "status", "phase", "progress", "error")
    return {
        **{k: j[k] for k in (*keys, "created_at", "finished_at", "created_by")},
        "backup_name": b["name"] if b else j["data"].get("name"),
        "can_undo": restores.can_undo(j),
    }


def find_backup(id: uuid.UUID) -> dict[str, Any]:
    b = ops.backup(str(id))
    if not b:
        raise not_found("Backup")
    return b


def record(ctx: Ctx, action: str, id: str | None, label: str, changes: dict | None = None) -> None:
    audit(ctx, action, "backup", SimpleNamespace(id=id) if id else None, label, changes)
    ctx.db.commit()


def reauthenticate(ctx: Ctx, password: str) -> None:
    """The person at the keyboard, not just an open session. Guessing is limited like signing in is."""
    key, now = f"reauth:{ctx.user.id}", datetime.now(UTC)
    recent = select(func.count()).where(
        LoginAttempt.key == key, LoginAttempt.created_at > now - timedelta(minutes=15)
    )
    if ctx.db.scalar(recent) >= 5:
        raise ApiError(429, "too_many_requests", "Too many wrong passwords. Try again in 15 minutes.")
    if not verify_password(password, ctx.user.password_hash):
        ctx.db.add(LoginAttempt(key=key))
        ctx.db.commit()
        raise invalid("password", "The password is not correct.")


# ── Overview and history ────────────────────────────────────────────────────


@router.get("/backups/overview")
def overview(ctx: View):
    rows, total = ops.backups()
    good = [b for b in rows if b["status"] == "completed" and b["type"] != "uploaded"]
    active = ops.active()
    stored = [b for b in rows if b["size_bytes"] and b["status"] not in ("failed", "queued", "running")]
    latest = next((b for b in rows if b["type"] != "uploaded" and b["status"] not in ("queued", "running")), None)
    return {
        "available": crypto.available(),
        "worker_online": ops.worker_online(),
        "offsite_available": bool(get_settings().backup_offsite_dir),
        "last_success_at": good[0]["finished_at"] if good else None,
        "last_status": latest and latest["status"],
        "total": total,
        "size_bytes": sum(b["size_bytes"] for b in stored),
        "free_bytes": storage.free_bytes(ops.folder()),
        "next_run_at": ops.get("next_run"),
        "active_job": active and job_out(active),
    }


@router.get("/backups")
def history(
    ctx: View,
    paging: Pages,
    type: Literal["manual", "automatic", "safety", "uploaded"] | None = None,
    status: Annotated[str | None, Query(max_length=20)] = None,
):
    sort = paging.sort or "-created_at"
    if sort.lstrip("-") not in ops.SORTS:
        raise invalid("sort", f"Sort by one of: {', '.join(ops.SORTS)}.")
    start = (paging.page - 1) * paging.page_size
    rows, total = ops.backups(paging.q, type, status, sort, paging.page_size, start)
    return paging.result([backup_out(b) for b in rows], total)


# ── Schedule ────────────────────────────────────────────────────────────────


class ScheduleIn(In):
    enabled: bool
    frequency: Literal["daily", "weekly", "monthly"]
    weekday: Annotated[int, Field(ge=1, le=7)]
    day: Annotated[int, Field(ge=1, le=31)]
    time: TimeText
    timezone: str
    retention_days: Annotated[int, Field(ge=1, le=3650)]
    include_documents: bool
    offsite: bool


@router.get("/backups/schedule")
def get_schedule(ctx: View):
    return {**backups.schedule(), "next_run_at": ops.get("next_run")}


@router.put("/backups/schedule")
def save_schedule(body: ScheduleIn, ctx: Manage):
    if body.timezone not in available_timezones():
        raise invalid("timezone", "Choose a time zone.")
    if body.offsite and not get_settings().backup_offsite_dir:
        raise invalid("offsite", "No off-server folder is set up on the server.")
    if body.enabled:
        need_key()
    old, new = backups.schedule(), body.model_dump()
    backups.save_schedule(new)
    changes = {k: [str(old[k]), str(v)] for k, v in new.items() if old[k] != v}
    if changes:
        record(ctx, "update", None, "Backup schedule", changes)
    return get_schedule(ctx)


# ── Making and managing ─────────────────────────────────────────────────────


def need_key() -> None:
    if not crypto.available():
        raise conflict("WMS_ENCRYPTION_KEY is not set on the server.", "no_encryption_key")


class BackupIn(In):
    kind: Literal["full", "database"]
    offsite: bool = False


@router.post("/backups", status_code=202)
def create(body: BackupIn, ctx: Create):
    need_key()
    if body.offsite and not get_settings().backup_offsite_dir:
        raise invalid("offsite", "No off-server folder is set up on the server.")
    row = ops.add_backup("manual", body.kind, ctx.user.name)
    job = ops.start("backup", ctx.user.name, new_backup=row, offsite=body.offsite)
    record(ctx, "create", row["id"], row["name"])
    return job_out(job)


@router.post("/backups/upload", status_code=202)
async def upload(request: Request, ctx: Restore, name: Annotated[str, Query(max_length=200)] = ""):
    """The archive is the plain request body: it is written straight to its place and never held in memory."""
    need_key()
    if ops.active():
        raise conflict("Another backup or restore is running. Try again when it has finished.", "job_running")
    limit = get_settings().max_backup_mb << 20
    too_large = ApiError(413, "too_large", f"The file is larger than {get_settings().max_backup_mb} MB.")
    if int(request.headers.get("content-length") or 0) > limit:
        raise too_large
    row = ops.add_backup("uploaded", "full", ctx.user.name, status="checking")
    row["name"] = f"uploaded-{re.sub('[^A-Za-z0-9-]+', '-', name.removesuffix(backups.SUFFIX))[:60]}-{row['id'][:4]}"
    target = backups.archive_path(row)
    part, size = target.with_name(target.name + ".part"), 0
    await run_in_threadpool(ctx.db.commit)  # an upload takes long: don't hold a database connection
    try:
        with part.open("wb") as out:
            os.chmod(part, 0o600)
            async for chunk in request.stream():
                size += len(chunk)
                if size > limit:
                    raise too_large
                if size == len(chunk) and not chunk.startswith(crypto.MAGIC[: len(chunk)]):
                    raise invalid("file", "This isn't a backup of the Work Management System.")
                await run_in_threadpool(out.write, chunk)
        if not size:
            raise invalid("file", "The file is empty.")
        os.replace(part, target)
    finally:
        part.unlink(missing_ok=True)
    try:
        job = ops.start("check", ctx.user.name, new_backup={**row, "size_bytes": size})
    except ApiError:
        target.unlink(missing_ok=True)
        raise
    await run_in_threadpool(record, ctx, "upload", row["id"], row["name"])
    return job_out(job)


@router.get("/backups/{id}")
def details(id: uuid.UUID, ctx: View):
    return backup_out(find_backup(id))


@router.get("/backups/{id}/content")
def download(id: uuid.UUID, ctx: Download):
    b = find_backup(id)
    path = backups.archive_path(b)
    if b["status"] not in READY or not path.is_file():
        raise not_found("Backup file")
    record(ctx, "download", b["id"], b["name"])
    return FileResponse(path, media_type="application/octet-stream", filename=path.name)


@router.delete("/backups/{id}", status_code=204)
def remove(id: uuid.UUID, ctx: Delete):
    b, active = find_backup(id), ops.active()
    if active and active["backup_id"] == b["id"]:
        raise conflict("This backup is in use right now.")
    kept = ops.get("kept") or {}
    if b["type"] == "safety" and b["info"].get("for_job") == kept.get("job_id"):
        raise conflict("This safety backup belongs to the last restore and is kept while that can be undone.")
    backups.delete(b)
    record(ctx, "delete", b["id"], b["name"])


@router.post("/backups/{id}/check", status_code=202)
def check(id: uuid.UUID, ctx: Restore):
    """Reads the whole archive and compares it with this server, before anybody decides to restore it."""
    need_key()
    b = find_backup(id)
    if b["status"] not in (*READY, "damaged"):
        raise conflict("This backup can't be used.")
    return job_out(ops.start("check", ctx.user.name, b["id"]))


# ── Restoring ───────────────────────────────────────────────────────────────


class RestoreIn(In):
    password: text(200)
    confirm: Literal["RESTORE"]


def job_data(ctx: Ctx) -> dict[str, str]:
    return {"workspace_id": str(ctx.workspace_id)}


@router.post("/backups/{id}/restore", status_code=202)
def restore(id: uuid.UUID, body: RestoreIn, ctx: Restore):
    need_key()
    b = find_backup(id)
    if b["status"] not in READY or not b["checked_at"]:
        raise conflict("Check this backup first.")
    if b["info"].get("incompatible"):
        raise conflict(b["info"]["incompatible"])
    if not ops.worker_online():
        raise conflict("The background worker isn't running, so nothing can be restored.", "worker_offline")
    reauthenticate(ctx, body.password)
    job = ops.start("restore", ctx.user.name, b["id"], name=b["name"], **job_data(ctx))
    record(ctx, "request_restore", b["id"], b["name"])
    return job_out(job)


@router.get("/backup-jobs")
def restore_history(ctx: View, paging: Pages):
    rows, total = ops.jobs(("restore", "undo"), paging.page_size, (paging.page - 1) * paging.page_size)
    return paging.result([job_out(j) for j in rows], total)


@router.get("/backup-jobs/{id}")
def job_details(id: uuid.UUID, ctx: View):
    j = ops.job(str(id))
    if not j:
        raise not_found("Job")
    safety = ops.backup(j["data"].get("safety_id") or "")
    return {**job_out(j), "safety_backup": safety and safety["name"], "log": ops.log_of(j["id"])}


@router.get("/backup-jobs/{id}/progress")
def progress(id: uuid.UUID) -> dict[str, Any]:
    """Without signing in, because a restore ends every session. The random id is all that is needed, and all that is
    told is how far the job is."""
    j = ops.job(str(id))
    if not j:
        raise not_found("Job")
    return {k: j[k] for k in ("id", "kind", "status", "phase", "progress", "error")}


@router.post("/backup-jobs/{id}/undo", status_code=202)
def undo(id: uuid.UUID, body: RestoreIn, ctx: Restore):
    j = ops.job(str(id))
    if not j or not restores.can_undo(j):
        raise conflict("This restore can't be undone any more.")
    if not ops.worker_online():
        raise conflict("The background worker isn't running, so nothing can be restored.", "worker_offline")
    reauthenticate(ctx, body.password)
    job = ops.start("undo", ctx.user.name, restore_id=j["id"], name="Previous database", **job_data(ctx))
    record(ctx, "request_undo_restore", j["id"], j["data"].get("name") or "Restore")
    return job_out(job)
