"""Backups and restores with the real pg_dump and pg_restore on a throw-away database."""

import hashlib
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app import worker
from app.core.config import get_settings
from app.core.db import SessionLocal
from app.models import AuditLog, Document, Employee, TelegramOutbox, User, Workspace
from app.services import backup as backups
from app.services import ops, pg, restore, storage
from tests.conftest import PASSWORD

YES = {"password": PASSWORD, "confirm": "RESTORE"}


def add_document(content: bytes) -> str:
    key = f"ab/{uuid.uuid4().hex}"
    storage.write(key, [content])
    with SessionLocal() as db:
        owner = db.scalar(select(User).where(User.email == "sokha@example.com"))
        db.add(
            Document(
                workspace_id=db.scalar(select(Workspace.id)),
                name="Contract.pdf",
                owner_id=owner.id,
                mime_type="application/pdf",
                size_bytes=len(content),
                sha256=hashlib.sha256(content).hexdigest(),
                storage_key=key,
            )
        )
        db.commit()
    return key


def rename(old: str, new: str) -> None:
    with SessionLocal() as db:
        db.scalar(select(Employee).where(Employee.name == old)).name = new
        db.commit()


def names() -> set[str]:
    with SessionLocal() as db:
        return set(db.scalars(select(Employee.name)))


def work() -> dict:
    """What the worker does with the waiting job."""
    job = ops.active()
    worker.run_job(job)
    return ops.job(job["id"])


def backup_now(c, **body) -> dict:
    answer = c.post("/backups", json={"kind": "full", **body})
    assert answer.status_code == 202, answer.text
    done = work()
    assert done["status"] == "succeeded", done["error"]
    return c.get(f"/backups/{answer.json()['backup_id']}").json()


def copies() -> list[str]:
    with pg.connect("postgres") as con:
        found = con.execute("SELECT datname FROM pg_database WHERE datname LIKE %s", [pg.live_name() + r"\_%"])
        return [n for (n,) in found]


# ── Making ──────────────────────────────────────────────────────────────────


def test_full_backup_holds_database_and_files(client, root):
    key = add_document(b"private" * 1000)
    b = backup_now(client("sokha"))
    assert b["status"] == "completed" and b["info"]["files"] == 1 and b["info"]["records"] > 10
    manifest = backups.inspect(root / "backups" / f"{b['name']}.wmsbackup")
    assert manifest["files"][key]["sha256"] == hashlib.sha256(b"private" * 1000).hexdigest()
    assert manifest["tables"]["employees"] == 5 and "sessions" not in manifest["tables"]
    raw = (root / "backups" / f"{b['name']}.wmsbackup").read_bytes()
    assert b"private" not in raw and b"sokha@example.com" not in raw  # encrypted
    assert not list((root / "backups" / "work").iterdir())


def test_database_only_backup_has_no_files(client):
    add_document(b"x")
    assert backup_now(client("sokha"), kind="database")["info"]["files"] == 0


def test_missing_document_is_reported(client):
    storage.path_of(add_document(b"gone")).unlink()
    b = backup_now(client("sokha"))
    assert b["status"] == "incomplete" and b["info"]["problem_count"] == 1


def test_offsite_copy(client, root):
    b = backup_now(client("sokha"), offsite=True)
    name = f"{b['name']}.wmsbackup"
    assert b["offsite"] == "copied"
    assert (root / "offsite" / name).read_bytes() == (root / "backups" / name).read_bytes()
    assert client("sokha").delete(f"/backups/{b['id']}").status_code == 204
    assert not (root / "offsite" / name).exists() and not (root / "backups" / name).exists()


def test_offsite_failure_keeps_the_backup(client, root):
    (root / "offsite").rmdir()
    (root / "offsite").write_text("not a folder")
    try:
        b = backup_now(client("sokha"), offsite=True)
        assert b["status"] == "completed" and b["offsite"] == "failed" and b["error"]
    finally:
        (root / "offsite").unlink()


def test_failed_backup_leaves_nothing(client, monkeypatch, root):
    monkeypatch.setattr(pg, "run", lambda *a, **k: (_ for _ in ()).throw(pg.PgError("pg_dump failed: no space")))
    c = client("sokha")
    id = c.post("/backups", json={"kind": "full"}).json()["backup_id"]
    assert work()["status"] == "failed"
    b = c.get(f"/backups/{id}").json()
    assert b["status"] == "failed" and "no space" in b["error"]
    assert not list((root / "backups").glob("*.wmsbackup*"))
    assert c.get(f"/backups/{id}/content").status_code == 404


def test_only_one_job_at_a_time(client, worker_on):
    c = client("sokha")
    b = backup_now(c)
    assert c.post("/backups", json={"kind": "full"}).status_code == 202
    for path, body in (("/backups", {"kind": "full"}), (f"/backups/{b['id']}/restore", YES)):
        answer = c.post(path, json=body)
        assert answer.status_code == 409 and answer.json()["error"]["code"] == "job_running"
    assert c.post("/backups/upload", content=b"WMSBACKUP1\n").status_code == 409


# ── Who may ─────────────────────────────────────────────────────────────────


def test_only_system_administrators(client, db):
    id = backup_now(client("sokha"))["id"]
    calls = [
        ("GET", "/backups"), ("GET", "/backups/overview"), ("GET", f"/backups/{id}"), ("GET", "/backups/schedule"),
        ("GET", f"/backups/{id}/content"), ("GET", "/backup-jobs"), ("POST", "/backups"), ("DELETE", f"/backups/{id}"),
        ("POST", f"/backups/{id}/check"), ("POST", f"/backups/{id}/restore"), ("POST", "/backups/upload"),
        ("PUT", "/backups/schedule"),
    ]  # fmt: skip
    assert client().get("/backups").status_code == 401
    # A workspace administrator without the server-wide right is refused like everybody else.
    db.scalar(select(User).where(User.email == "sokha@example.com")).is_system_admin = False
    db.commit()
    for who in ("sokha", "sreymom", "bopha"):
        c = client(who)
        assert not [p for p in c.get("/auth/me").json()["permissions"] if p.startswith("backups.")]
        for method, path in calls:
            assert c.request(method, path, json={}).status_code == 403, (who, method, path)
    assert ops.backup(id)


def test_downloads_are_recorded(client, db):
    c = client("sokha")
    b = backup_now(c)
    answer = c.get(f"/backups/{b['id']}/content")
    assert answer.content.startswith(b"WMSBACKUP1") and b["name"] in answer.headers["content-disposition"]
    actions = set(db.scalars(select(AuditLog.action).where(AuditLog.entity_type == "backup")))
    assert actions == {"create", "download"}


# ── Restoring ───────────────────────────────────────────────────────────────


def test_restore_and_undo(client, worker_on, db):
    kept, c = add_document(b"in the backup"), client("sokha")
    b = backup_now(c)
    storage.path_of(kept).unlink()
    later = add_document(b"uploaded later")
    rename("Bopha Meas", "Changed Later")

    answer = c.post(f"/backups/{b['id']}/restore", json=YES)
    assert answer.status_code == 202, answer.text
    done = work()
    assert done["status"] == "succeeded", done["error"]
    assert "Bopha Meas" in names() and "Changed Later" not in names()
    assert storage.path_of(kept).read_bytes() == b"in the backup"
    assert storage.path_of(later).exists()  # files are only added
    assert not ops.maintenance() and copies() == [restore.names(done["id"])[1]]
    assert c.get("/auth/me").status_code == 401  # everybody signs in again

    c = client("sokha")
    history = c.get("/backup-jobs").json()["items"]
    assert history[0]["status"] == "succeeded" and history[0]["can_undo"]
    details = c.get(f"/backup-jobs/{done['id']}").json()
    assert details["log"] and details["safety_backup"]
    safety = ops.backup(done["data"]["safety_id"])
    # "incomplete", because the file of a document was gone when it was made.
    assert safety["type"] == "safety" and safety["status"] == "incomplete"
    assert c.delete(f"/backups/{safety['id']}").status_code == 409
    assert db.scalar(select(AuditLog.id).where(AuditLog.action == "restore"))
    db.close()

    assert c.post(f"/backup-jobs/{done['id']}/undo", json=YES).status_code == 202
    undone = work()
    assert undone["status"] == "succeeded", undone["error"]
    assert "Changed Later" in names() and "Bopha Meas" not in names()
    assert len(copies()) == 1
    # The undo can be undone as well, the first restore no longer.
    c = client("sokha")
    assert [j["can_undo"] for j in c.get("/backup-jobs").json()["items"]] == [True, False]


def test_restore_needs_password_words_and_worker(client):
    c = client("sokha")
    url = f"/backups/{backup_now(c)['id']}/restore"
    assert c.post(url, json=YES).json()["error"]["code"] == "worker_offline"
    ops.hold_lease("test")
    assert c.post(url, json={"password": PASSWORD, "confirm": "yes"}).status_code == 422
    for _ in range(5):
        assert c.post(url, json={**YES, "password": "wrong"}).status_code == 422
    assert c.post(url, json=YES).status_code == 429
    assert not ops.active()


@pytest.mark.parametrize("broken", ["pg_restore", "safety", "switch", "rows"])
def test_failed_restore_changes_nothing(client, worker_on, monkeypatch, broken):
    c = client("sokha")
    b = backup_now(c)
    rename("Bopha Meas", "Changed Later")
    assert c.post(f"/backups/{b['id']}/restore", json=YES).status_code == 202

    def fail(*args, **kwargs):
        raise pg.PgError("It broke.")

    run = pg.run
    if broken == "pg_restore":
        monkeypatch.setattr(pg, "run", lambda tool, *a, **k: fail() if tool == "pg_restore" else run(tool, *a, **k))
    elif broken == "safety":
        monkeypatch.setattr(backups, "make", fail)
    elif broken == "switch":
        monkeypatch.setattr(pg, "switch", fail)
    else:
        monkeypatch.setattr(pg, "count_rows", lambda *a: {})
    done = work()
    assert done["status"] == "failed" and done["error"]
    assert "Changed Later" in names() and copies() == [] and not ops.maintenance()
    assert c.get("/auth/me").status_code == 200


def test_switches_back_when_the_result_is_unusable(client, worker_on, monkeypatch):
    c = client("sokha")
    b = backup_now(c)
    rename("Bopha Meas", "Changed Later")
    c.post(f"/backups/{b['id']}/restore", json=YES)
    known = pg.known_revisions
    after_switch = lambda: set() if restore.switched(ops.active()) else known()  # noqa: E731
    monkeypatch.setattr(pg, "known_revisions", after_switch)
    assert work()["status"] == "failed"
    assert "Changed Later" in names() and copies() == []


def test_crash_before_and_after_the_switch(client, worker_on, monkeypatch):
    c = client("sokha")
    b = backup_now(c)
    rename("Bopha Meas", "Changed Later")

    class Killed(BaseException): ...

    def die(*args, **kwargs):
        raise Killed

    c.post(f"/backups/{b['id']}/restore", json=YES)
    with monkeypatch.context() as m, pytest.raises(Killed):
        m.setattr(restore, "switch", die)
        worker.run_job(ops.active())
    assert ops.maintenance() and c.get("/auth/me").status_code == 503
    worker.recover()
    assert not ops.maintenance() and "Changed Later" in names() and copies() == [] and not ops.active()

    job = c.post(f"/backups/{b['id']}/restore", json=YES).json()
    with monkeypatch.context() as m, pytest.raises(Killed):
        m.setattr(restore, "keep_replaced", die)
        worker.run_job(ops.active())
    worker.recover()
    assert ops.job(job["id"])["status"] == "succeeded" and "Bopha Meas" in names()
    assert restore.can_undo(ops.job(job["id"]))


def test_maintenance_answers_only_progress(client):
    c = client("sokha")
    id = c.post("/backups", json={"kind": "full"}).json()["id"]
    ops.put("maintenance", True)
    refused = c.get("/employees")
    assert refused.status_code == 503 and refused.json()["error"]["code"] == "maintenance"
    assert client().get("/live").status_code == 200
    assert set(client().get(f"/backup-jobs/{id}/progress").json()) == {
        "id", "kind", "status", "phase", "progress", "error",
    }  # fmt: skip
    assert client().get(f"/backup-jobs/{uuid.uuid4()}/progress").status_code == 404


# ── Uploads and damage ──────────────────────────────────────────────────────


def test_upload_check_and_restore(client, worker_on, root):
    c = client("sokha")
    b = backup_now(c)
    content = c.get(f"/backups/{b['id']}/content").content
    rename("Bopha Meas", "Changed Later")
    job = c.post("/backups/upload?name=../../evil.wmsbackup", content=content).json()
    assert c.post(f"/backups/{job['backup_id']}/restore", json=YES).status_code == 409  # not checked yet
    assert work()["status"] == "succeeded"
    uploaded = c.get(f"/backups/{job['backup_id']}").json()
    assert uploaded["type"] == "uploaded" and uploaded["info"]["incompatible"] is None
    assert "/" not in uploaded["name"] and ".." not in uploaded["name"]
    assert c.post(f"/backups/{job['backup_id']}/restore", json=YES).status_code == 202
    assert work()["status"] == "succeeded" and "Bopha Meas" in names()


def test_foreign_and_large_uploads_are_refused(client, root, monkeypatch):
    c = client("sokha")
    assert c.post("/backups/upload", content=b"PK\x03\x04 a zip file").status_code == 422
    assert c.post("/backups/upload", content=b"").status_code == 422
    monkeypatch.setattr(get_settings(), "max_backup_mb", 0)
    assert c.post("/backups/upload", content=b"WMSBACKUP1\n123").status_code == 413
    chunks = (x for x in (b"WMSBACKUP1\n", b"123"))  # no Content-Length
    assert c.post("/backups/upload", content=chunks).status_code == 413
    assert not list((root / "backups").glob("*.wmsbackup*")) and not ops.active()


@pytest.mark.parametrize("damage", ["flip", "cut", "append", "header"])
def test_damaged_archives_are_found(client, root, damage):
    c = client("sokha")
    b = backup_now(c)
    path = root / "backups" / f"{b['name']}.wmsbackup"
    raw = bytearray(path.read_bytes())
    if damage == "flip":
        raw[len(raw) // 2] ^= 1
    elif damage == "cut":
        raw = raw[:-40]
    elif damage == "append":
        raw += b"more"
    else:
        raw[30] ^= 1
    path.write_bytes(raw)
    c.post(f"/backups/{b['id']}/check")
    assert work()["status"] == "failed"
    assert c.get(f"/backups/{b['id']}").json()["status"] == "damaged"
    assert c.post(f"/backups/{b['id']}/restore", json=YES).status_code == 409


def test_other_key_and_newer_version(client, worker_on, monkeypatch):
    c = client("sokha")
    b = backup_now(c)
    with monkeypatch.context() as m:
        m.setattr(get_settings(), "encryption_key", "another-key-another-key-another-key")
        c.post(f"/backups/{b['id']}/check")
        assert "another encryption key" in work()["error"]
    c.post(f"/backups/{b['id']}/check")
    known = pg.known_revisions()
    monkeypatch.setattr(pg, "known_revisions", lambda: known - {"0002"})
    assert work()["status"] == "succeeded"
    answer = c.post(f"/backups/{b['id']}/restore", json=YES)
    assert answer.status_code == 409 and "newer version" in answer.text


# ── Schedule and retention ──────────────────────────────────────────────────

PLAN = {**backups.DEFAULTS, "enabled": True}


@pytest.mark.parametrize(
    ("change", "after", "expected"),
    [
        ({}, "2026-10-07T00:00", "2026-10-07T18:00"),  # 01:00 in Phnom Penh is 18:00 UTC the day before
        ({}, "2026-10-07T18:00", "2026-10-08T18:00"),
        ({"frequency": "weekly", "weekday": 1, "timezone": "UTC"}, "2026-10-07T00:00", "2026-10-12T01:00"),
        ({"frequency": "monthly", "day": 31, "timezone": "UTC"}, "2027-02-01T00:00", "2027-02-28T01:00"),
        ({"frequency": "monthly", "day": 5, "timezone": "UTC"}, "2026-10-05T02:00", "2026-11-05T01:00"),
    ],
)
def test_next_run(change, after, expected):
    start = datetime.fromisoformat(after).replace(tzinfo=UTC)
    assert backups.next_run({**PLAN, **change}, start) == datetime.fromisoformat(expected).replace(tzinfo=UTC)


def test_scheduled_backup_retries_and_moves_on(client, monkeypatch):
    c = client("sokha")
    assert c.put("/backups/schedule", json={**PLAN, "timezone": "Nowhere"}).status_code == 422
    saved = c.put("/backups/schedule", json=PLAN).json()
    due = datetime.fromisoformat(saved["next_run_at"])
    worker.plan_backups(due - timedelta(minutes=1))
    assert not ops.active()
    worker.plan_backups(due + timedelta(days=3))  # the server was off for three days: caught up once
    job = ops.active()
    assert job["data"]["scheduled"] and datetime.fromisoformat(ops.get("next_run")) > due + timedelta(days=3)
    with monkeypatch.context() as m:
        m.setattr(pg, "check_tools", lambda con: (_ for _ in ()).throw(pg.PgError("no tools")))
        assert not worker.run_job(job)
    worker.retry_later(job)
    worker.plan_backups()
    assert not ops.active()
    worker.plan_backups(datetime.now(UTC) + timedelta(minutes=11))
    assert ops.active()["data"]["attempt"] == 2
    assert work()["status"] == "succeeded"
    worker.retry_later({"data": {"attempt": 3}})
    assert ops.get("retry") is None


def test_retention_only_touches_old_automatic_backups(client, root):
    c = client("sokha")
    rows = {}
    for name, type, days, status in (
        ("old", "automatic", 40, "completed"),
        ("newest", "automatic", 35, "completed"),
        ("failed", "automatic", 32, "failed"),
        ("manual", "manual", 400, "completed"),
        ("safety", "safety", 400, "completed"),
    ):
        row = ops.add_backup(type, "full", "Test", status=status)
        row["created_at"] = (datetime.now(UTC) - timedelta(days=days)).isoformat()
        ops.insert_backup(row)
        backups.archive_path(row).write_bytes(b"x")
        rows[name] = row
    backups.apply_retention()
    left = {b["id"] for b in c.get("/backups").json()["items"]}
    # The newest good one stays, although it is past its time too.
    assert left == {rows[n]["id"] for n in ("newest", "manual", "safety")}
    assert not backups.archive_path(rows["old"]).exists()


def test_history_pages_and_filters(client):
    for n in range(30):
        ops.insert_backup(ops.add_backup("manual" if n % 2 else "automatic", "full", f"Person {n:02}", "failed"))
    c = client("sokha")
    pages = [c.get("/backups", params={"page": p, "page_size": 12, "sort": "type"}).json() for p in (1, 2, 3)]
    ids = [b["id"] for p in pages for b in p["items"]]
    assert len(ids) == len(set(ids)) == 30 and pages[0]["total"] == 30
    assert c.get("/backups", params={"type": "manual"}).json()["total"] == 15
    assert c.get("/backups", params={"q": "person 07"}).json()["total"] == 1
    assert c.get("/backups", params={"sort": "name; DROP TABLE backups"}).status_code == 422


def test_results_reach_telegram(client, telegram_ready, db):
    backup_now(client("sokha"))
    row = db.scalar(select(TelegramOutbox).where(TelegramOutbox.event == "backup.succeeded"))
    assert row and "MB" in row.body


def test_command_line_restores_a_file(client, root, monkeypatch):
    from app import cli

    b = backup_now(client("sokha"))
    archive = root / "saved.wmsbackup"
    (root / "backups" / f"{b['name']}.wmsbackup").rename(archive)
    rename("Bopha Meas", "Changed Later")
    # A new server: nothing is known about any backup.
    (root / "backups" / "operations.db").unlink()
    cli.restore_file(archive)
    assert "Bopha Meas" in names()
