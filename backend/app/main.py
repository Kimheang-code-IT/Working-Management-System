import re

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api import attendance, auth, backups, insights, telegram, workspace
from app.core import errors
from app.core.config import get_settings
from app.core.db import Db
from app.services import ops

settings = get_settings()
app = FastAPI(
    title="Work Management System API",
    version="1.0.0",
    docs_url="/docs" if settings.docs_enabled else None,
    redoc_url=None,
    openapi_url="/openapi.json" if settings.docs_enabled else None,
)

# Still answered while a restore replaces the database: neither touches PostgreSQL.
ALWAYS_OPEN = re.compile(r"/api/v1/(live|backup-jobs/[0-9a-f-]{36}/progress)")


def closed(path: str) -> bool:
    return ops.maintenance() and not ALWAYS_OPEN.fullmatch(path)


errors.install(app, closed)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
    allow_headers=["Content-Type", "X-CSRF-Token"],
    expose_headers=["X-Request-ID", "Content-Disposition"],
)

api = APIRouter(prefix="/api/v1")
for module in (auth, workspace, attendance, insights, telegram, backups):
    api.include_router(module.router)


@api.get("/live", tags=["health"])
def live() -> dict[str, str]:
    """The process runs. Unlike /health it says nothing about the database."""
    return {"status": "ok"}


@api.get("/health", tags=["health"])
def health(db: Db) -> dict[str, str]:
    db.execute(text("SELECT 1"))
    return {"status": "ok"}


app.include_router(api)
