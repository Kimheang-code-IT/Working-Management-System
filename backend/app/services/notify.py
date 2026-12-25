import uuid
from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import Employee, Membership, Notification, User, Workspace
from app.services.telegram import publish_personal


def notify(
    db: Session,
    workspace: Workspace,
    user_ids: Iterable[uuid.UUID | None],
    type: str,
    title: str,
    message: str,
    link: str,
    key: str,
    skip: uuid.UUID | None = None,
) -> int:
    """Writes one inbox entry per person. `key` identifies the event, so repeating it never notifies twice."""
    if not workspace.settings.notifications.get(type, True):
        return 0
    wanted = {u for u in user_ids if u and u != skip}
    if not wanted:
        return 0
    people = db.scalars(
        select(User)
        .join(Membership, Membership.user_id == User.id)
        .where(
            User.id.in_(wanted),
            User.is_active,
            Membership.workspace_id == workspace.id,
            Membership.status == "active",
        )
    )
    rows = [
        {
            "id": uuid.uuid4(),
            "workspace_id": workspace.id,
            "user_id": user.id,
            "type": type,
            "title": title[:160],
            "message": message[:400],
            "link": link,
            "dedupe_key": key,
        }
        for user in people
        if (user.preferences.get("notifications") or {}).get(type, True)
    ]
    if not rows:
        return 0
    query = insert(Notification).values(rows).on_conflict_do_nothing().returning(Notification.user_id)
    told = db.scalars(query).all()
    if told:
        publish_personal(db, workspace, told, type, link, key)
    return len(told)


def user_ids_of(db: Session, employee_ids: Iterable[uuid.UUID | None]) -> list[uuid.UUID]:
    ids = [i for i in employee_ids if i]
    return list(db.scalars(select(Employee.user_id).where(Employee.id.in_(ids), Employee.user_id.is_not(None))))
