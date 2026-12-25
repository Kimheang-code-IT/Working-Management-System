"""Tests use a real PostgreSQL (docker compose -f docker-compose.test.yml run --build --rm test) and a pretend Telegram."""

import json
import os
import shutil
import tempfile
import threading
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest


class FakeTelegram:
    """Answers like the Bot API. `replies` holds what a method answers next instead of success."""

    BOT = {"id": 4242, "username": "wms_test_bot", "is_bot": True}

    def __init__(self) -> None:
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self) -> None:
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                _, token, method = self.path.split("/")
                status, answer = fake.answer(token.removeprefix("bot"), method, body)
                data = json.dumps(answer).encode()
                self.send_response(status)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def log_message(self, *args) -> None: ...

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.reset()

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server.server_port}"

    def reset(self) -> None:
        self.calls: list[tuple[str, dict]] = []
        self.replies: dict[str, list[tuple[int, dict]]] = {}
        self.updates: list[dict] = []
        self.bot = self.BOT

    def answer(self, token: str, method: str, body: dict) -> tuple[int, dict]:
        self.calls.append((method, body))
        if self.replies.get(method):
            return self.replies[method].pop(0)
        if token.startswith("999"):
            return 401, {"ok": False, "error_code": 401, "description": "Unauthorized"}
        result = {
            "getMe": self.bot,
            "getChat": {"id": body.get("chat_id"), "title": "Office"},
            "sendMessage": {"message_id": len(self.calls)},
            "getUpdates": [u for u in self.updates if u["update_id"] >= body.get("offset", 0)],
        }[method]
        return 200, {"ok": True, "result": result}

    def fail(self, method: str, status: int, description: str, **parameters) -> None:
        reply = {"ok": False, "error_code": status, "description": description, "parameters": parameters}
        self.replies.setdefault(method, []).append((status, reply))

    @property
    def sent(self) -> list[dict]:
        return [body for method, body in self.calls if method == "sendMessage"]


ROOT = Path(tempfile.mkdtemp(prefix="wms-test-"))
FAKE = FakeTelegram()
os.environ.setdefault("WMS_DATABASE_URL", "postgresql+psycopg://wms:gen@127.0.0.1:5439/wms_test")
os.environ |= {
    "WMS_ENVIRONMENT": "test",
    "WMS_ENCRYPTION_KEY": "only-for-tests-0123456789abcdefghijkl",
    "WMS_STORAGE_DIR": str(ROOT / "files"),
    "WMS_BACKUP_DIR": str(ROOT / "backups"),
    "WMS_BACKUP_OFFSITE_DIR": str(ROOT / "offsite"),
    "WMS_APP_URL": "https://wms.test",
    "WMS_ALLOWED_ORIGINS": "https://wms.test",
    "WMS_TELEGRAM_API_URL": FAKE.url,
}

from fastapi.testclient import TestClient  # noqa: E402

from app import cli  # noqa: E402
from app.core.db import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.services import ops, pg, reminders, restore, telegram, telegram_link  # noqa: E402

PASSWORD = "correct horse battery"
TOKEN = "123456789:" + "A" * 35
assert pg.live_name().endswith("_test"), "Tests replace the whole database: use one whose name ends with _test."
restore.DRAIN = 3


@pytest.fixture(scope="session", autouse=True)
def database():
    cli.migrate()
    yield
    engine.dispose()
    shutil.rmtree(ROOT, ignore_errors=True)


def drop_copies() -> None:
    with pg.connect("postgres", autocommit=True) as con:
        names = [n for (n,) in con.execute("SELECT datname FROM pg_database")]
    for name in names:
        if name.startswith((f"{pg.live_name()}_restore_", f"{pg.live_name()}_before_")):
            pg.drop_copy(name)


@pytest.fixture(autouse=True)
def clean(database):
    """Every test starts with the sample workspace, no files and no backups."""
    engine.dispose()
    drop_copies()
    with pg.connect() as con:
        con.execute("TRUNCATE workspaces, users, login_attempts CASCADE")
    for name in ("files", "backups", "offsite"):
        shutil.rmtree(ROOT / name, ignore_errors=True)
        (ROOT / name).mkdir()
    FAKE.reset()
    telegram._ready_at.clear()
    reminders._told.clear()
    telegram_link._looked = 0.0
    with SessionLocal() as db:
        cli.seed(db, PASSWORD)
        db.commit()


@pytest.fixture
def fake() -> FakeTelegram:
    return FAKE


@pytest.fixture
def db():
    with SessionLocal() as session:
        yield session


@pytest.fixture
def root() -> Path:
    return ROOT


@pytest.fixture
def client() -> Callable[..., TestClient]:
    """client("sokha") is signed in: system administrator. "sreymom" is a manager, "bopha" an employee."""

    def sign_in(name: str | None = None) -> TestClient:
        c = TestClient(app, base_url="https://wms.test")
        if name:
            answer = c.post("/api/v1/auth/login", json={"email": f"{name}@example.com", "password": PASSWORD})
            assert answer.status_code == 200, answer.text
            c.headers["X-CSRF-Token"] = c.cookies["wms_csrf"]
        c.base_url = "https://wms.test/api/v1"
        return c

    return sign_in


@pytest.fixture
def worker_on():
    """As if the worker were running; the tests run its jobs themselves."""
    ops.hold_lease("test")


@pytest.fixture
def telegram_ready(client) -> None:
    """Telegram is set up with one group."""
    c = client("sokha")
    assert c.patch("/telegram", json={"bot_token": TOKEN, "enabled": True}).status_code == 200
    assert c.post("/telegram/destinations", json={"name": "Office", "chat_id": "-100123"}).status_code == 201
    FAKE.calls.clear()
