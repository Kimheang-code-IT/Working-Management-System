"""PostgreSQL's own tools and the few commands that work on whole databases."""

import os
import re
import subprocess
from pathlib import Path

import psycopg
from alembic.config import Config
from alembic.script import ScriptDirectory
from psycopg import sql
from sqlalchemy import make_url

from alembic import command
from app.core.config import get_settings

ROOT = Path(__file__).resolve().parents[2]


class PgError(Exception):
    """The message is safe to show: it never holds connection details."""


def live_name() -> str:
    return make_url(get_settings().database_url).database


def url_of(name: str) -> str:
    return make_url(get_settings().database_url).set(database=name).render_as_string(hide_password=False)


def connect(name: str | None = None, autocommit: bool = False) -> psycopg.Connection:
    url = make_url(get_settings().database_url)
    return psycopg.connect(
        host=url.host, port=url.port or 5432, user=url.username, password=url.password, dbname=name or url.database,
        autocommit=autocommit, connect_timeout=10,
    )  # fmt: skip


def run(tool: str, *args: str, database: str) -> str:
    """Runs pg_dump or pg_restore. The password goes through the environment, never the command line."""
    url = make_url(get_settings().database_url)
    env = {k: v for k, v in os.environ.items() if not k.startswith(("WMS_", "PG"))}
    env |= {"PGHOST": url.host or "", "PGPORT": str(url.port or 5432), "PGUSER": url.username or ""}
    env |= {"PGPASSWORD": url.password or "", "PGCONNECT_TIMEOUT": "10"}
    try:
        done = subprocess.run([tool, f"--dbname={database}", *args], env=env, capture_output=True, text=True)
    except FileNotFoundError:
        raise PgError(f"{tool} is not installed on the server.") from None
    if done.returncode:
        lines = [line for line in done.stderr.splitlines() if line.strip()]
        raise PgError(f"{tool} failed: {' '.join(lines[:2])[:300]}")
    return done.stdout


def tool_major(tool: str) -> int:
    try:
        out = subprocess.run([tool, "--version"], capture_output=True, text=True, check=True).stdout
    except (FileNotFoundError, subprocess.CalledProcessError):
        raise PgError(f"{tool} is not installed on the server.") from None
    return int(re.search(r"\) (\d+)", out).group(1))


def server_major(connection: psycopg.Connection) -> int:
    return connection.info.server_version // 10000


def check_tools(connection: psycopg.Connection) -> None:
    server = server_major(connection)
    for tool in ("pg_dump", "pg_restore"):
        if tool_major(tool) != server:
            raise PgError(f"{tool} is version {tool_major(tool)}, but the database is version {server}.")


# ── Schema versions ─────────────────────────────────────────────────────────


def _alembic(url: str | None = None) -> Config:
    config = Config(ROOT / "alembic.ini")
    config.attributes["url"] = url
    return config


def migrate(database: str | None = None) -> None:
    command.upgrade(_alembic(database and url_of(database)), "head")


def known_revisions() -> set[str]:
    return {r.revision for r in ScriptDirectory.from_config(_alembic()).walk_revisions()}


def revision(connection: psycopg.Connection) -> str | None:
    return connection.execute("SELECT version_num FROM alembic_version").fetchone()[0]


# ── Whole databases ─────────────────────────────────────────────────────────


def exists(name: str) -> bool:
    with connect("postgres", autocommit=True) as con:
        return bool(con.execute("SELECT 1 FROM pg_database WHERE datname = %s", [name]).fetchone())


def create(name: str) -> None:
    with connect("postgres", autocommit=True) as con:
        con.execute(sql.SQL("CREATE DATABASE {} TEMPLATE template0").format(sql.Identifier(name)))


def drop_copy(name: str) -> None:
    """Drops a copy made by a restore. Refuses every other name, above all the live database."""
    if not re.fullmatch(re.escape(live_name()) + r"_(restore|before)_[0-9a-f]{8}", name):
        raise PgError("Only copies made by a restore can be dropped.")
    with connect("postgres", autocommit=True) as con:
        con.execute(sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(name)))


def switch(new: str, keep_as: str) -> None:
    """Makes `new` the live database and keeps the current one as `keep_as`: both or neither."""
    live = live_name()
    rename = sql.SQL("ALTER DATABASE {} RENAME TO {}")
    for attempt in range(10):
        with connect("postgres", autocommit=True) as con:
            names = [live, new]
            con.execute("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = ANY(%s)", [names])
            try:
                with con.transaction():
                    con.execute(rename.format(sql.Identifier(live), sql.Identifier(keep_as)))
                    con.execute(rename.format(sql.Identifier(new), sql.Identifier(live)))
                return
            except psycopg.errors.ObjectInUse:
                if attempt == 9:
                    raise PgError("The database is still in use, so it couldn't be replaced.") from None


def count_rows(connection: psycopg.Connection, skip: tuple[str, ...] = ()) -> dict[str, int]:
    tables = connection.execute("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1").fetchall()
    return {
        t: connection.execute(sql.SQL("SELECT count(*) FROM {}").format(sql.Identifier(t))).fetchone()[0]
        for (t,) in tables
        if t not in skip
    }
