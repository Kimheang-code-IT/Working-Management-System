"""The permission catalogue and the three default roles. Admin always has everything."""

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import Permission

SCOPES = ("own", "team", "all")
RANK = {s: i for i, s in enumerate(SCOPES)}

# code: (description, can it be limited to own/team records)
CATALOGUE: dict[str, tuple[str, bool]] = {
    "employees.view": ("See employee profiles", True),
    "employees.create": ("Add employees", False),
    "employees.edit": ("Edit employee profiles and status", True),
    "employees.delete": ("Delete employees without history", False),
    "employees.manage": ("Manage departments and positions", False),
    "projects.view": ("See projects", True),
    "projects.create": ("Create projects", False),
    "projects.edit": ("Edit, close and archive projects", True),
    "projects.delete": ("Delete projects without tasks", False),
    "tasks.view": ("See tasks", True),
    "tasks.create": ("Create tasks", True),
    "tasks.edit": ("Edit and assign tasks", True),
    "tasks.delete": ("Delete tasks", True),
    "attendance.view": ("See attendance", True),
    "attendance.create": ("Check in and out", False),
    "attendance.edit": ("Correct attendance", True),
    "attendance.manage": ("Manage QR stations", False),
    "requests.view": ("See leave and permission requests", True),
    "requests.create": ("Submit requests", False),
    "requests.approve": ("Approve, reject and cancel requests", True),
    "requests.manage": ("Adjust leave balances", False),
    "documents.view": ("Use documents", False),
    "documents.create": ("Upload files and create folders", False),
    "documents.share": ("Share documents", False),
    "documents.delete": ("Delete documents forever", False),
    "documents.manage": ("Access every document in the workspace", False),
    "meetings.view": ("See meetings", True),
    "meetings.create": ("Schedule meetings", False),
    "meetings.edit": ("Edit meetings and record minutes", True),
    "meetings.delete": ("Delete meetings", True),
    "reports.view": ("See reports", False),
    "reports.export": ("Export reports", False),
    "users.view": ("See user accounts", False),
    "users.manage": ("Create accounts and change access", False),
    "roles.view": ("See roles", False),
    "roles.manage": ("Manage roles and permissions", False),
    "settings.view": ("See workspace settings", False),
    "settings.manage": ("Change workspace settings", False),
    "audit.view": ("See the audit history", False),
    "telegram.manage": ("Set up Telegram and its destinations", False),
    "telegram.events": ("Choose Telegram events and texts", False),
    "telegram.logs": ("See Telegram deliveries", False),
    "telegram.retry": ("Send failed Telegram messages again", False),
    "backups.view": ("See backups (system administrators only)", False),
    "backups.create": ("Make backups (system administrators only)", False),
    "backups.download": ("Download backups (system administrators only)", False),
    "backups.delete": ("Delete backups (system administrators only)", False),
    "backups.restore": ("Restore the system (system administrators only)", False),
    "backups.manage": ("Change backup settings (system administrators only)", False),
}

# Which optional module a permission belongs to. Others are always available.
MODULE_OF = {
    "projects": "projects",
    "tasks": "projects",
    "attendance": "attendance",
    "requests": "requests",
    "documents": "documents",
    "meetings": "meetings",
    "reports": "reports",
}

# A backup holds the data of every workspace, so no workspace role is enough: the account itself must also be a system
# administrator, which only a command on the server can grant (python -m app.cli system-admin).
SYSTEM_ONLY = "backups."


def sync(db: Session) -> None:
    """The catalogue in the code is the truth; the table only gives roles something to point at."""
    for code, (description, scoped) in CATALOGUE.items():
        module, action = code.split(".")
        values = {"module": module, "action": action, "description": description, "scoped": scoped}
        query = insert(Permission).values(code=code, **values)
        db.execute(query.on_conflict_do_update(index_elements=["code"], set_=values))


# A module can only be on while the ones it needs are on.
MODULE_NEEDS = {"requests": ("attendance",)}

DEFAULT_ROLES: dict[str, tuple[str, str, dict[str, str]]] = {
    "admin": ("Admin", "Full access to the workspace.", dict.fromkeys(CATALOGUE, "all")),
    "manager": (
        "Manager",
        "Leads a team and its projects, and decides on the team's requests.",
        {
            "employees.view": "team",
            "projects.view": "team",
            "projects.create": "all",
            "projects.edit": "team",
            "tasks.view": "team",
            "tasks.create": "team",
            "tasks.edit": "team",
            "tasks.delete": "team",
            "attendance.view": "team",
            "attendance.create": "all",
            "attendance.edit": "team",
            "requests.view": "team",
            "requests.create": "all",
            "requests.approve": "team",
            "documents.view": "all",
            "documents.create": "all",
            "documents.share": "all",
            "documents.delete": "all",
            "meetings.view": "team",
            "meetings.create": "all",
            "meetings.edit": "own",
            "meetings.delete": "own",
            "reports.view": "all",
            "reports.export": "all",
        },
    ),
    "employee": (
        "Employee",
        "Works with their own records, assigned tasks and shared documents.",
        {
            "employees.view": "own",
            "projects.view": "own",
            "tasks.view": "own",
            "attendance.view": "own",
            "attendance.create": "all",
            "requests.view": "own",
            "requests.create": "all",
            "documents.view": "all",
            "documents.create": "all",
            "documents.share": "all",
            "documents.delete": "all",
            "meetings.view": "own",
        },
    ),
}
