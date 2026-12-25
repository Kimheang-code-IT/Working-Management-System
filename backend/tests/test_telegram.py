"""Telegram with a pretend Bot API: nothing here reaches the real one."""

import logging
from datetime import UTC, date, datetime, time, timedelta

import pytest
from sqlalchemy import select, update

from app.core.config import get_settings
from app.core.db import SessionLocal
from app.models import (
    AttendanceRecord,
    AuditLog,
    Employee,
    Meeting,
    Project,
    Task,
    TelegramAccount,
    TelegramDestination,
    TelegramOutbox,
    TelegramSettings,
    User,
    WorkSchedule,
    Workspace,
)
from app.services import reminders, telegram, telegram_link
from app.services.notify import notify
from app.services.telegram_events import EVENTS, PERSONAL, SAMPLE, allowed, unknown_variables
from tests.conftest import TOKEN


def publish(event="backup.succeeded", key="1", **values) -> bool:
    with SessionLocal() as db:
        queued = telegram.publish(db, db.scalar(select(Workspace)), event, key, {"name": "x", "size": "1 MB", **values})
        db.commit()
        return queued


def deliver(later: int = 0) -> None:
    """One round of the worker, `later` seconds from now."""
    telegram._ready_at.clear()
    with SessionLocal() as db:
        if later:
            ahead = TelegramOutbox.next_attempt_at - timedelta(seconds=later)
            db.execute(
                update(TelegramOutbox).where(TelegramOutbox.status == "pending").values(next_attempt_at=ahead)
            )
            db.commit()
        telegram.deliver(db)


def outbox() -> list[TelegramOutbox]:
    with SessionLocal() as db:
        return list(db.scalars(select(TelegramOutbox).order_by(TelegramOutbox.created_at)))


# ── Configuration ───────────────────────────────────────────────────────────


def test_token_is_checked_encrypted_and_never_returned(client, db, fake, caplog):
    caplog.set_level(logging.DEBUG)
    c = client("sokha")
    assert c.patch("/telegram", json={"enabled": True}).status_code == 409
    for bad in ("nonsense", "999999999:" + "B" * 35, "123:../../x"):
        answer = c.patch("/telegram", json={"bot_token": bad})
        assert answer.status_code == 422 and bad not in answer.text
    answer = c.patch("/telegram", json={"bot_token": TOKEN, "enabled": True, "language": "both"})
    assert answer.json()["bot_username"] == "wms_test_bot" and answer.json()["status"] == "connected"
    assert TOKEN not in answer.text + c.get("/telegram").text
    stored = db.scalar(select(TelegramSettings))
    assert TOKEN not in stored.bot_token and telegram.token_of(stored) == TOKEN
    assert TOKEN not in str([e.changes for e in db.scalars(select(AuditLog))])
    c.post("/telegram/test")
    get_settings().telegram_api_url, url = "http://127.0.0.1:9", get_settings().telegram_api_url
    try:
        assert c.post("/telegram/test").status_code == 502
    finally:
        get_settings().telegram_api_url = url
    assert TOKEN not in caplog.text


def test_permissions(client, telegram_ready):
    c = client("bopha")
    calls = [("GET", "/telegram"), ("PATCH", "/telegram"), ("POST", "/telegram/test"), ("GET", "/telegram/events"),
             ("PUT", "/telegram/events/task.due"), ("GET", "/telegram/templates"), ("GET", "/telegram/deliveries"),
             ("POST", "/telegram/destinations")]  # fmt: skip
    for method, path in calls:
        assert c.request(method, path, json={}).status_code == 403, path
    assert c.get("/telegram/account").json()["available"]


def test_destinations(client, fake, telegram_ready):
    c = client("sokha")
    fake.fail("getChat", 400, "Bad Request: chat not found")
    wrong = c.post("/telegram/destinations", json={"name": "HR", "chat_id": "-100555"})
    assert wrong.status_code == 422 and "chat_id" in wrong.text
    assert c.post("/telegram/destinations", json={"name": "HR", "chat_id": "https://x"}).status_code == 422
    hr = c.post("/telegram/destinations", json={"name": "HR", "chat_id": "-100555", "topic_id": 7}).json()
    assert not hr["is_default"]
    assert c.post("/telegram/destinations", json={"name": "hr", "chat_id": "-100556"}).status_code == 409
    c.patch(f"/telegram/destinations/{hr['id']}", json={**{k: hr[k] for k in ("name", "chat_id")}, "is_default": True})
    assert [d["name"] for d in c.get("/telegram").json()["destinations"] if d["is_default"]] == ["HR"]
    assert c.delete(f"/telegram/destinations/{hr['id']}").status_code == 409  # the default one
    assert c.post(f"/telegram/destinations/{hr['id']}/test").json() == {"sent": True}
    assert "Test message" in fake.sent[-1]["text"]
    fake.fail("sendMessage", 403, "Forbidden: bot was kicked from the group chat")
    assert c.post(f"/telegram/destinations/{hr['id']}/test").status_code == 502
    log = c.get("/telegram/deliveries", params={"status": "failed"}).json()
    assert log["total"] == 1 and "blocked or removed" in log["items"][0]["error"]


def test_another_workspace_sees_nothing(client, telegram_ready, db):
    from app import cli

    publish()
    _, user = cli.create_workspace(db, "Other", "other@example.com", "Other", "correct horse battery")
    db.commit()
    c = client("other")
    assert c.get("/telegram").json()["destinations"] == [] and not c.get("/telegram").json()["has_token"]
    assert c.get("/telegram/deliveries").json()["total"] == 0
    destination = db.scalar(select(TelegramDestination.id))
    assert c.delete(f"/telegram/destinations/{destination}").status_code == 404
    rule = c.put("/telegram/events/task.due", json={"enabled": True, "destination_id": str(destination)})
    assert rule.status_code == 422
    assert c.post(f"/telegram/deliveries/{outbox()[0].id}/retry").status_code == 404


# ── Events and texts ────────────────────────────────────────────────────────


def test_every_default_text_is_valid():
    for event, e in EVENTS.items():
        assert not unknown_variables(event, e.en + e.km), event
        assert set(e.variables) <= set(SAMPLE), event
        assert not {"reason", "type", "document", "email", "phone"} & set(allowed(event)), event
    from app.models import NOTIFICATION_TYPES

    assert set(PERSONAL) == set(NOTIFICATION_TYPES)


def test_routing(client, fake, telegram_ready):
    c = client("sokha")
    assert not publish("attendance.late", employee="A", time="08:20", minutes=20)  # off until chosen
    hr = c.post("/telegram/destinations", json={"name": "HR", "chat_id": "-100555", "topic_id": 7}).json()
    c.put("/telegram/events/attendance.late", json={"enabled": True, "destination_id": hr["id"]})
    c.put("/telegram/events/backup.succeeded", json={"enabled": False})
    assert publish("attendance.late", employee="A", time="08:20", minutes=20)
    assert not publish("attendance.late", employee="A", time="08:20", minutes=20)  # the same event again
    assert not publish("backup.succeeded")
    deliver()
    assert [(m["chat_id"], m["message_thread_id"]) for m in fake.sent] == [("-100555", 7)]
    assert fake.sent[0]["text"] == "A arrived 20 minutes late (08:20)."


@pytest.mark.parametrize(("language", "wanted"), [("en", "done"), ("km", "រួចរាល់"), ("both", "done\n\nរួចរាល់")])
def test_templates_and_languages(client, fake, telegram_ready, language, wanted):
    c = client("sokha")
    c.patch("/telegram", json={"language": language})
    url = "/telegram/templates/backup.succeeded"
    assert c.put(url, json={"en": "{password}", "km": "x"}).status_code == 422
    texts = {"en": "{name} done", "km": "{name} រួចរាល់"}
    preview = c.post(f"{url}/preview", json=texts).json()["text"]
    assert SAMPLE["name"] in preview and "{" not in preview
    assert c.put(url, json=texts).json()["customised"]
    publish(name="{link}")  # a value is never read as a variable
    deliver()
    assert fake.sent[0]["text"].replace("{link} ", "") == wanted and "parse_mode" not in fake.sent[0]
    assert not c.delete(url).json()["customised"]


def test_off_means_off(client, fake, telegram_ready):
    publish(key="1")
    client("sokha").patch("/telegram", json={"enabled": False})
    assert not publish(key="2")
    deliver()
    assert fake.sent == [] and [r.status for r in outbox()] == ["cancelled"]


# ── Delivery ────────────────────────────────────────────────────────────────


def test_retry_after_network_and_server_errors(fake, telegram_ready):
    publish()
    fake.fail("sendMessage", 502, "Bad Gateway")
    deliver()
    row = outbox()[0]
    assert (row.status, row.attempts) == ("pending", 1) and row.next_attempt_at > datetime.now(UTC)
    deliver()
    assert len(fake.sent) == 1  # not before its time
    deliver(later=60)
    row = outbox()[0]
    assert row.status == "sent" and row.attempts == 2 and row.error is None
    deliver(later=60)
    assert len(fake.sent) == 2  # sent once


def test_gives_up_and_can_be_sent_again(client, fake, telegram_ready):
    publish()
    for _ in range(telegram.MAX_ATTEMPTS):
        fake.fail("sendMessage", 500, "Internal")
        deliver(later=24 * 3600)
    assert outbox()[0].status == "failed"
    c = client("sokha")
    failed = c.get("/telegram/deliveries").json()["items"][0]
    assert c.post(f"/telegram/deliveries/{failed['id']}/retry").status_code == 204
    deliver()
    assert outbox()[0].status == "sent"
    assert c.post(f"/telegram/deliveries/{failed['id']}/retry").status_code == 409


def test_rate_limit_waits_as_told(fake, telegram_ready):
    publish()
    fake.fail("sendMessage", 429, "Too Many Requests", retry_after=40)
    deliver()
    row = outbox()[0]
    assert row.status == "pending" and row.attempts == 0
    assert row.next_attempt_at > datetime.now(UTC) + timedelta(seconds=35)


@pytest.mark.parametrize(
    ("status", "text", "error"),
    [
        (401, "Unauthorized", "token is not valid"),
        (403, "Forbidden: bot was blocked by the user", "blocked"),
        (400, "Bad Request: chat not found", "chat was not found"),
        (400, "Bad Request: message thread not found", "topic ID"),
    ],
)
def test_permanent_errors_fail_at_once(fake, telegram_ready, status, text, error):
    publish()
    fake.fail("sendMessage", status, text)
    deliver()
    assert outbox()[0].status == "failed" and error in outbox()[0].error


def test_group_that_became_a_supergroup(fake, telegram_ready, db):
    publish()
    fake.fail("sendMessage", 400, "group chat was upgraded", migrate_to_chat_id=-100999)
    deliver()
    deliver(later=5)
    assert fake.sent[-1]["chat_id"] == "-100999" and outbox()[0].status == "sent"
    assert db.scalar(select(TelegramDestination.chat_id)) == "-100999"


def test_interrupted_sending_is_not_repeated(fake, telegram_ready, db):
    publish()
    old = datetime.now(UTC) - timedelta(minutes=10)
    db.execute(update(TelegramOutbox).values(status="sending", next_attempt_at=old))
    db.commit()
    deliver()
    assert fake.sent == [] and "may have arrived" in outbox()[0].error


def test_one_chat_gets_one_message_at_a_time(fake, telegram_ready):
    for n in range(3):
        publish(key=str(n))
    deliver()
    assert len(fake.sent) == 1 and sorted(r.status for r in outbox()) == ["pending", "pending", "sent"]


def test_trouble_never_reaches_the_caller(client, telegram_ready, db, monkeypatch):
    workspace = db.scalar(select(Workspace))
    db.scalar(select(Employee).where(Employee.name == "Bopha Meas")).name = "Saved Anyway"
    monkeypatch.setattr(telegram, "compose", lambda *a: 1 / 0)
    assert not telegram.publish(db, workspace, "backup.succeeded", "1", {})
    db.commit()
    assert db.scalar(select(Employee.id).where(Employee.name == "Saved Anyway"))


# ── From the modules ────────────────────────────────────────────────────────


def test_attendance_events(client, telegram_ready, db):
    c = client("sokha")
    for event in ("check_in", "late"):
        c.put(f"/telegram/events/attendance.{event}", json={"enabled": True})
    # Work started an hour ago (or at midnight, just after it).
    workspace = db.scalar(select(Workspace))
    now = datetime.now(telegram.ZoneInfo(workspace.settings.timezone))
    start = time(0, 0) if now.hour == 0 else time(now.hour - 1, now.minute)
    values = {"start_time": start, "end_time": time(23, 59), "break_start": None, "break_end": None}
    db.execute(update(WorkSchedule).values(work_days=[1, 2, 3, 4, 5, 6, 7], grace_minutes=0, **values))
    db.commit()
    assert client("bopha").post("/attendance/check-in").status_code == 200
    assert {r.event for r in outbox()} == {"attendance.check_in", "attendance.late"}
    assert all("Bopha Meas" in r.body for r in outbox())


def test_daily_attendance_reminders(client, telegram_ready, db):
    c = client("sokha")
    for event in reminders.DAILY:
        c.put(f"/telegram/events/{event}", json={"enabled": True})
    workspace = db.scalar(select(Workspace))
    day = date(2026, 10, 7)  # a Wednesday
    bopha = db.scalar(select(Employee).where(Employee.name == "Bopha Meas"))
    came = datetime(2026, 10, 7, 1, 0, tzinfo=UTC)
    db.add(AttendanceRecord(workspace_id=workspace.id, employee_id=bopha.id, work_date=day, check_in_at=came))
    db.commit()
    reminders.run(db, datetime(2026, 10, 7, 10, 15, tzinfo=UTC))  # 17:15 in Phnom Penh, work ends at 17:00
    assert outbox() == []
    for minute in (31, 32):
        reminders.run(db, datetime(2026, 10, 7, 10, minute, tzinfo=UTC))
        reminders._told.clear()  # as after a restart
    texts = {r.event: r.body for r in outbox()}
    assert len(outbox()) == 3
    assert "Present: 1" in texts["attendance.summary"] and "Absent: 4" in texts["attendance.summary"]
    assert "Bopha" not in texts["attendance.absent"] and "Dara Kim" in texts["attendance.absent"]
    assert "Bopha Meas" in texts["attendance.missing_checkout"]


def test_task_and_meeting_reminders(client, telegram_ready, db):
    c = client("sokha")
    for event in ("task.due", "task.overdue", "meeting.reminder"):
        c.put(f"/telegram/events/{event}", json={"enabled": True})
    workspace, boss = db.scalar(select(Workspace)), db.scalar(select(Employee).where(Employee.code == "EMP-001"))
    project = Project(workspace_id=workspace.id, code="P1", name="Relocation", manager_id=boss.id)
    db.add(project)
    db.flush()
    dues = {"Tomorrow": date(2026, 10, 8), "Yesterday": date(2026, 10, 6), "Long ago": date(2026, 9, 1)}
    for n, (title, due) in enumerate(dues.items()):
        db.add(Task(workspace_id=workspace.id, project_id=project.id, number=n, title=title, due_date=due))
    begins = datetime(2026, 10, 7, 4, 0, tzinfo=UTC)
    meeting = {"organizer_id": boss.id, "end_at": begins + timedelta(hours=1), "agenda": "Secret plans"}
    db.add(Meeting(workspace_id=workspace.id, title="Weekly review", start_at=begins, **meeting))
    db.commit()
    for _ in range(2):
        reminders.run(db, datetime(2026, 10, 7, 3, 30, tzinfo=UTC))
    texts = {r.event: r.body for r in outbox()}
    assert len(outbox()) == 3
    assert "Tomorrow" in texts["task.due"] and "Yesterday" in texts["task.overdue"]
    assert "11:00" in texts["meeting.reminder"] and "https://wms.test/meetings/" in texts["meeting.reminder"]
    assert "Secret" not in texts["meeting.reminder"]


# ── A person's own account ──────────────────────────────────────────────────


def say(fake, text: str, chat: int = 77, kind: str = "private") -> None:
    message = {"text": text, "chat": {"id": chat, "type": kind}, "from": {"username": "bopha_m"}}
    fake.updates.append({"update_id": len(fake.updates) + 1, "message": message})
    with SessionLocal() as db:
        telegram_link.collect(db, force=True)


def test_linking_and_personal_messages(client, fake, telegram_ready, db):
    c = client("bopha")
    url = c.post("/telegram/account/link").json()["url"]
    code = url.split("start=")[1]
    assert url.startswith("https://t.me/wms_test_bot?start=")
    say(fake, "/start wrong-code")
    say(fake, f"/start {code}", kind="group")
    assert not c.get("/telegram/account").json()["linked"]
    say(fake, f"/start {code}")
    assert c.get("/telegram/account").json() | {"linked_at": None} == {
        "available": True, "linked": True, "blocked": False, "username": "bopha_m", "linked_at": None,
    }  # fmt: skip
    client("dara").post("/telegram/account/link")
    say(fake, f"/start {code}", chat=78)  # works once
    assert db.scalar(select(TelegramAccount.chat_id)) == "77"

    bopha = db.scalar(select(User).where(User.email == "bopha@example.com"))
    workspace = db.scalar(select(Workspace))
    details = ("Request approved", "Sick leave: private reason", "/leave", "r1")
    for _ in range(2):
        notify(db, workspace, [bopha.id], "request_decided", *details)
    db.commit()
    [row] = outbox()
    assert row.chat_id == "77" and "private" not in row.body and "Sick" not in row.body
    assert "https://wms.test/leave" in row.body

    fake.fail("sendMessage", 403, "Forbidden: bot was blocked by the user")
    deliver()
    assert c.get("/telegram/account").json()["blocked"]
    c.delete("/telegram/account")
    assert not c.get("/telegram/account").json()["linked"]
    assert client("sokha").post(f"/telegram/deliveries/{row.id}/retry").status_code == 409


def test_a_new_bot_forgets_the_links(client, fake, telegram_ready, db):
    code = client("bopha").post("/telegram/account/link").json()["url"].split("start=")[1]
    say(fake, f"/start {code}")
    fake.bot = {"id": 1, "username": "other_bot"}
    client("sokha").patch("/telegram", json={"bot_token": "222222222:" + "C" * 35})
    assert db.scalar(select(TelegramAccount)) is None
