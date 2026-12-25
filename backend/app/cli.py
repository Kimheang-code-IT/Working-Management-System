"""Commands for whoever runs the server.

python -m app.cli migrate                            create or update the database
python -m app.cli create-workspace NAME EMAIL        first workspace and its administrator (asks for a password)
python -m app.cli system-admin EMAIL [--remove]      may back up and restore the whole server
python -m app.cli backup [--database-only]           make a backup now, without the worker
python -m app.cli restore FILE                       restore an archive, also onto an empty server
python -m app.cli seed                               sample people for development
"""

import argparse
import getpass
import os
import re
import secrets
import shutil
import sys
from datetime import date, time
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import SessionLocal
from app.core.errors import ApiError
from app.core.permissions import DEFAULT_ROLES, sync
from app.core.security import hash_password
from app.models import (
    Department,
    Employee,
    Membership,
    Role,
    RolePermission,
    User,
    WorkSchedule,
    Workspace,
    WorkspaceSettings,
)
from app.services import backup as backups
from app.services import ops, pg
from app.services.storage import read_chunks


def migrate() -> None:
    pg.migrate()
    with SessionLocal() as db:
        sync(db)
        db.commit()


def user_by_email(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(func.lower(User.email) == email.lower()))


def create_workspace(db: Session, name: str, email: str, person: str, password: str) -> tuple[Workspace, User]:
    if user_by_email(db, email):
        sys.exit("This email is already used.")
    if len(password) < 8:
        sys.exit("Use a password of at least 8 characters.")
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:50] or "workspace"
    workspace = Workspace(name=name, slug=f"{slug}-{secrets.token_hex(2)}", settings=WorkspaceSettings())
    user = User(email=email, name=person, password_hash=hash_password(password), is_active=True)
    db.add_all([workspace, user])
    db.flush()
    for key, (label, description, permissions) in DEFAULT_ROLES.items():
        rows = [RolePermission(permission_code=c, scope=s) for c, s in permissions.items()]
        db.add(Role(workspace_id=workspace.id, key=key, name=label, description=description, permissions=rows))
    db.flush()
    add_member(db, workspace, user, "admin")
    hours = {"start_time": time(8), "end_time": time(17), "break_start": time(12), "break_end": time(13)}
    start = date(2020, 1, 1)
    days = [1, 2, 3, 4, 5]
    db.add(WorkSchedule(workspace_id=workspace.id, effective_from=start, work_days=days, grace_minutes=10, **hours))
    db.flush()
    return workspace, user


def add_member(db: Session, workspace: Workspace, user: User, role: str) -> None:
    found = db.scalar(select(Role).where(Role.workspace_id == workspace.id, Role.key == role))
    db.add(Membership(workspace_id=workspace.id, user_id=user.id, status="active", roles=[found]))


def seed(db: Session, password: str) -> None:
    """The people of the frontend's sample data. Never for production."""
    if get_settings().production:
        sys.exit("Sample data is only for development.")
    if db.scalar(select(Workspace.id).limit(1)):
        sys.exit("There is already a workspace; nothing was changed.")
    workspace, sokha = create_workspace(db, "Mekong Works", "sokha@example.com", "Sokha Chan", password)
    sokha.is_system_admin = True
    office = Department(workspace_id=workspace.id, name="Operations")
    db.add(office)
    db.flush()
    people = [("sokha", "Sokha Chan", None), ("sreymom", "Sreymom Ly", "manager"), ("bopha", "Bopha Meas", "employee")]
    people += [("dara", "Dara Kim", "employee"), ("vannak", "Vannak Heng", "employee")]
    manager = None
    for number, (key, name, role) in enumerate(people, 1):
        user = sokha
        if role:
            user = User(email=f"{key}@example.com", name=name, password_hash=sokha.password_hash, is_active=True)
            db.add(user)
            db.flush()
            add_member(db, workspace, user, role)
        employee = Employee(
            workspace_id=workspace.id,
            code=f"EMP-{number:03}",
            name=name,
            user_id=user.id,
            department_id=office.id,
            manager_id=manager,
            hire_date=date(2024, 1, 8),
            status="active",
        )
        db.add(employee)
        db.flush()
        manager = manager or employee.id
        if role == "manager":
            manager = employee.id


def run_now(job: dict) -> None:
    from app.worker import run_job

    if not run_job(job):
        sys.exit(f"Failed: {ops.job(job['id'])['error']}")


def restore_file(path: Path) -> None:
    """For a new or broken server, when nobody can sign in. Run it while the worker is stopped."""
    if ops.worker_online():
        sys.exit("Stop the worker first: docker compose stop worker")
    row = ops.add_backup("uploaded", "full", "Command line", status="checking")
    row["name"] = f"uploaded-{row['id'][:8]}"
    target = backups.archive_path(row)
    if path.stat().st_size > shutil.disk_usage(target.parent).free:
        sys.exit("There isn't enough free space.")
    with path.open("rb") as source, target.open("wb") as out:
        for chunk in read_chunks(source):
            out.write(chunk)
    run_now(ops.start("check", "Command line", new_backup={**row, "size_bytes": path.stat().st_size}))
    reason = ops.backup(row["id"])["info"].get("incompatible")
    if reason:
        sys.exit(reason)
    run_now(ops.start("restore", "Command line", row["id"], name=row["name"]))
    print("Restored. Everyone has to sign in again.")


def ask_password() -> str:
    given = os.environ.get("WMS_NEW_PASSWORD")
    if given:
        return given
    if not sys.stdin.isatty():
        sys.exit("Set WMS_NEW_PASSWORD or run this in a terminal.")
    first = getpass.getpass("Password: ")
    if first != getpass.getpass("Again: "):
        sys.exit("The passwords differ.")
    return first


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description=__doc__, formatter_class=argparse.RawTextHelpFormatter)  # fmt: skip # noqa: E501
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("migrate")
    new = commands.add_parser("create-workspace")
    new.add_argument("name")
    new.add_argument("email")
    new.add_argument("--person", default="Administrator")
    system = commands.add_parser("system-admin")
    system.add_argument("email")
    system.add_argument("--remove", action="store_true")
    make = commands.add_parser("backup")
    make.add_argument("--database-only", action="store_true")
    commands.add_parser("restore").add_argument("file", type=Path)
    commands.add_parser("seed")
    args = parser.parse_args()

    if args.command == "migrate":
        migrate()
    elif args.command == "backup":
        row = ops.add_backup("manual", "database" if args.database_only else "full", "Command line")
        run_now(ops.start("backup", "Command line", new_backup=row))
        print(backups.archive_path(row))
    elif args.command == "restore":
        restore_file(args.file)
    else:
        with SessionLocal() as db:
            if args.command == "create-workspace":
                create_workspace(db, args.name, args.email, args.person, ask_password())
            elif args.command == "seed":
                seed(db, ask_password())
            else:
                user = user_by_email(db, args.email)
                if not user:
                    sys.exit("There is no account with this email.")
                user.is_system_admin = not args.remove
            db.commit()
        print("Done.")


if __name__ == "__main__":
    try:
        main()
    except ApiError as problem:
        sys.exit(problem.message)
