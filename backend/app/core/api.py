"""Shared request/response pieces: pagination, sorting, text fields and lookups."""

import uuid
from typing import Annotated, Any, Generic, TypeVar

from fastapi import Depends, Query
from pydantic import BaseModel, ConfigDict, StringConstraints
from sqlalchemy import Select, func, select

from app.core.deps import Ctx
from app.core.errors import ApiError, invalid, not_found

T = TypeVar("T")


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Ref(Out):
    id: uuid.UUID
    name: str


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


def text(max_length: int, min_length: int = 1):
    return Annotated[str, StringConstraints(strip_whitespace=True, min_length=min_length, max_length=max_length)]


class Paging:
    def __init__(
        self,
        page: Annotated[int, Query(ge=1, le=100_000)] = 1,
        page_size: Annotated[int, Query(ge=1, le=200)] = 25,
        sort: Annotated[
            str | None, Query(max_length=40, description="Field name; prefix with - for descending")
        ] = None,
        q: Annotated[str | None, Query(max_length=100, description="Search text")] = None,
    ):
        self.page, self.page_size, self.sort = page, page_size, sort
        self.q = (q or "").strip()

    def order(self, allowed: dict[str, Any], default: str, tiebreak: Any) -> list[Any]:
        key = self.sort or default
        column = allowed.get(key.lstrip("-"))
        if column is None:
            raise invalid("sort", f"Sort by one of: {', '.join(allowed)}.")
        return [column.desc().nulls_last() if key.startswith("-") else column.asc().nulls_last(), tiebreak]

    def like(self) -> str:
        escaped = self.q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        return f"%{escaped}%"

    def run(self, ctx: Ctx, query: Select) -> tuple[list[Any], int]:
        total = ctx.db.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0
        rows = ctx.db.scalars(query.limit(self.page_size).offset((self.page - 1) * self.page_size)).unique().all()
        return list(rows), total

    def result(self, items: list[Any], total: int) -> dict[str, Any]:
        return {"items": items, "total": total, "page": self.page, "page_size": self.page_size}

    def slice(self, rows: list[Any]) -> dict[str, Any]:
        start = (self.page - 1) * self.page_size
        return self.result(rows[start : start + self.page_size], len(rows))


Pages = Annotated[Paging, Depends()]


def find(ctx: Ctx, model: type[T], id: uuid.UUID | None, what: str, lock: bool = False) -> T:
    """The record, only if it belongs to the caller's workspace."""
    query = select(model).where(model.id == id, model.workspace_id == ctx.workspace_id)
    if lock:
        query = query.with_for_update(of=model).execution_options(populate_existing=True)
    row = ctx.db.scalar(query)
    if row is None:
        raise not_found(what)
    return row


def find_ref(ctx: Ctx, model: type[T], id: uuid.UUID | None, field: str, what: str) -> T | None:
    """A record named in a form: a wrong id is a field error, not a 404."""
    if id is None:
        return None
    try:
        return find(ctx, model, id, what)
    except ApiError:
        raise invalid(field, f"{what} was not found.") from None


def changed(row: Any, values: dict[str, Any]) -> dict[str, Any]:
    """Applies `values` and returns {field: [old, new]} for the audit log."""
    changes = {}
    for key, value in values.items():
        old = getattr(row, key)
        if old != value:
            changes[key] = [None if old is None else str(old), None if value is None else str(value)]
            setattr(row, key, value)
    return changes
