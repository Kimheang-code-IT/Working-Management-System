from typing import Any

from app.core.deps import Ctx
from app.models import AuditLog


def audit(
    ctx: Ctx,
    action: str,
    entity_type: str,
    entity: Any,
    label: str,
    changes: dict | None = None,
    reason: str | None = None,
) -> None:
    """Adds an entry to the caller's transaction, so it exists exactly when the change does. Never pass secrets."""
    ctx.db.add(
        AuditLog(
            workspace_id=ctx.workspace_id,
            actor_id=ctx.user.id,
            actor_name=ctx.user.name,
            action=action,
            entity_type=entity_type,
            entity_id=str(entity.id) if hasattr(entity, "id") else None,
            entity_label=label[:200],
            changes=changes or None,
            reason=reason,
            ip=ctx.ip,
        )
    )
