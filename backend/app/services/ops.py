"""What the server knows about backups and restores, kept in a small SQLite file next to the archives.

It can't be in PostgreSQL: a restore replaces that database, and with it the record of the restore itself.
"""

import json
import os
import sqlite3
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from app.core.config import get_settings
from app.core.errors import conflict

SCHEMA = """
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS backups (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL,
    size_bytes INTEGER, created_at TEXT NOT NULL, finished_at TEXT, created_by TEXT NOT NULL, error TEXT,
    offsite TEXT, checked_at TEXT, info TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, backup_id TEXT, status TEXT NOT NULL, phase TEXT, progress INTEGER,
    created_at TEXT NOT NULL, finished_at TEXT, created_by TEXT NOT NULL, error TEXT,
    data TEXT NOT NULL DEFAULT '{}'
);
-- Never two backups or restores at once, whoever asks for them.
CREATE UNIQUE INDEX IF NOT EXISTS one_active_job ON jobs ((1)) WHERE status IN ('queued', 'running');
CREATE TABLE IF NOT EXISTS job_log (job_id TEXT NOT NULL, at TEXT NOT NULL, message TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS job_log_job ON job_log (job_id);
"""
JSON = {"info", "data"}
LEASE = timedelta(seconds=30)


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds")


def folder() -> Path:
    path = get_settings().backup_dir
    path.mkdir(parents=True, exist_ok=True, mode=0o700)
    return path


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    path = folder() / "operations.db"
    fresh = not path.exists()
    con = sqlite3.connect(path, timeout=15)
    try:
        con.row_factory = sqlite3.Row
        if fresh:
            os.chmod(path, 0o600)
        con.executescript(SCHEMA) if fresh or not _ready(con) else None
        with con:
            yield con
    finally:
        con.close()


def _ready(con: sqlite3.Connection) -> bool:
    return bool(con.execute("SELECT 1 FROM sqlite_master WHERE name = 'job_log_job'").fetchone())


def _dict(row: sqlite3.Row | None) -> dict[str, Any] | None:
    return row and {k: json.loads(row[k]) if k in JSON else row[k] for k in row.keys()}


def _insert(con: sqlite3.Connection, table: str, values: dict[str, Any]) -> None:
    names = ", ".join(values)
    data = [json.dumps(v) if k in JSON else v for k, v in values.items()]
    con.execute(f"INSERT INTO {table} ({names}) VALUES ({', '.join('?' * len(data))})", data)


def _update(table: str, id: str, values: dict[str, Any]) -> None:
    data = [json.dumps(v) if k in JSON else v for k, v in values.items()]
    with connect() as con:
        con.execute(f"UPDATE {table} SET {', '.join(f'{k} = ?' for k in values)} WHERE id = ?", [*data, id])


# ── Settings ────────────────────────────────────────────────────────────────


def get(key: str, default: Any = None) -> Any:
    with connect() as con:
        row = con.execute("SELECT value FROM settings WHERE key = ?", [key]).fetchone()
    return json.loads(row["value"]) if row else default


def put(key: str, value: Any) -> None:
    with connect() as con:
        con.execute("INSERT OR REPLACE INTO settings VALUES (?, ?)", [key, json.dumps(value)])


def maintenance() -> bool:
    """While a restore switches databases nobody may read or write."""
    # Looked up on every request, so without creating anything.
    return (get_settings().backup_dir / "operations.db").exists() and bool(get("maintenance"))


# ── Backups ─────────────────────────────────────────────────────────────────

SORTS = ("created_at", "name", "type", "size_bytes", "status", "created_by")


def backup(id: str) -> dict[str, Any] | None:
    with connect() as con:
        return _dict(con.execute("SELECT * FROM backups WHERE id = ?", [id]).fetchone())


def backups(
    q: str = "", type: str | None = None, status: str | None = None, sort: str = "-created_at", limit=-1, offset=0
) -> tuple[list[dict[str, Any]], int]:
    where, args = ["1 = 1"], []
    if q:
        where.append("(instr(lower(name), lower(?)) OR instr(lower(created_by), lower(?)))")
        args += [q, q]
    for name, value in (("type", type), ("status", status)):
        if value:
            where.append(f"{name} = ?")
            args.append(value)
    column = sort.lstrip("-")
    assert column in SORTS
    order = f"{column} {'DESC' if sort.startswith('-') else 'ASC'}, id"
    condition = " AND ".join(where)
    with connect() as con:
        total = con.execute(f"SELECT count(*) FROM backups WHERE {condition}", args).fetchone()[0]
        query = f"SELECT * FROM backups WHERE {condition} ORDER BY {order} LIMIT ? OFFSET ?"
        return [_dict(r) for r in con.execute(query, [*args, limit, offset])], total


def insert_backup(row: dict[str, Any]) -> None:
    with connect() as con:
        _insert(con, "backups", row)


def set_backup(id: str, **values: Any) -> None:
    _update("backups", id, values)


def remove_backup(id: str) -> None:
    with connect() as con:
        con.execute("DELETE FROM backups WHERE id = ?", [id])


# ── Jobs ────────────────────────────────────────────────────────────────────


def add_backup(type: str, kind: str, created_by: str, status: str = "queued", **info: Any) -> dict[str, Any]:
    id = str(uuid.uuid4())
    name = f"wms-{kind}-{datetime.now(UTC):%Y%m%d-%H%M%S}-{id[:4]}"
    row = dict(id=id, name=name, type=type, kind=kind, status=status, created_at=now(), created_by=created_by)
    return {**row, "info": info}


def start(
    kind: str, created_by: str, backup_id: str | None = None, new_backup: dict | None = None, **data: Any
) -> dict[str, Any]:
    """Queues a job for the worker. Refused while another one is waiting or running."""
    id = str(uuid.uuid4())
    row = dict(id=id, kind=kind, backup_id=new_backup["id"] if new_backup else backup_id, status="queued")
    row |= dict(progress=0, created_at=now(), created_by=created_by, data=data)
    try:
        with connect() as con:
            if new_backup:
                _insert(con, "backups", new_backup)
            _insert(con, "jobs", row)
    except sqlite3.IntegrityError:
        raise conflict("Another backup or restore is running. Try again when it has finished.", "job_running") from None
    return job(id)


def job(id: str) -> dict[str, Any] | None:
    with connect() as con:
        return _dict(con.execute("SELECT * FROM jobs WHERE id = ?", [id]).fetchone())


def jobs(kinds: tuple[str, ...], limit=-1, offset=0) -> tuple[list[dict[str, Any]], int]:
    marks = ", ".join("?" * len(kinds))
    query = f"SELECT * FROM jobs WHERE kind IN ({marks}) ORDER BY created_at DESC, id LIMIT ? OFFSET ?"
    with connect() as con:
        total = con.execute(f"SELECT count(*) FROM jobs WHERE kind IN ({marks})", kinds).fetchone()[0]
        return [_dict(r) for r in con.execute(query, [*kinds, limit, offset])], total


def active() -> dict[str, Any] | None:
    with connect() as con:
        return _dict(con.execute("SELECT * FROM jobs WHERE status IN ('queued', 'running')").fetchone())


def set_job(id: str, **values: Any) -> None:
    _update("jobs", id, values)


def log(job_id: str, message: str) -> None:
    with connect() as con:
        con.execute("INSERT INTO job_log VALUES (?, ?, ?)", [job_id, now(), message[:1000]])


def log_of(job_id: str) -> list[dict[str, Any]]:
    with connect() as con:
        rows = con.execute("SELECT at, message FROM job_log WHERE job_id = ? ORDER BY rowid", [job_id])
        return [dict(r) for r in rows]


# ── The one worker ──────────────────────────────────────────────────────────


def hold_lease(holder: str) -> bool:
    """True while `holder` is the only worker. Another one takes over when the lease isn't renewed for 30 seconds."""
    with connect() as con:
        con.execute("BEGIN IMMEDIATE")
        row = con.execute("SELECT value FROM settings WHERE key = 'worker'").fetchone()
        current = json.loads(row["value"]) if row else None
        fresh = current and datetime.now(UTC) - datetime.fromisoformat(current["at"]) < LEASE
        if fresh and current["holder"] != holder:
            return False
        value = json.dumps({"holder": holder, "at": now()})
        con.execute("INSERT OR REPLACE INTO settings VALUES ('worker', ?)", [value])
        return True


def release_lease(holder: str) -> None:
    if (get("worker") or {}).get("holder") == holder:
        put("worker", None)


def worker_online() -> bool:
    current = get("worker")
    return bool(current) and datetime.now(UTC) - datetime.fromisoformat(current["at"]) < LEASE
