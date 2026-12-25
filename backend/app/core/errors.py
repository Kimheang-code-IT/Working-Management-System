import logging
import uuid
from collections.abc import Callable

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.exc import IntegrityError
from starlette.exceptions import HTTPException

log = logging.getLogger("wms")


class ErrorDetail(BaseModel):
    code: str
    message: str
    request_id: str | None = None
    fields: dict[str, list[str]] | None = None


class ErrorBody(BaseModel):
    error: ErrorDetail


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, fields: dict[str, list[str]] | None = None):
        super().__init__(message)
        self.status, self.code, self.message, self.fields = status, code, message, fields


def not_found(what: str = "This record") -> ApiError:
    return ApiError(404, "not_found", f"{what} was not found.")


def forbidden(message: str = "You don't have permission to do that.") -> ApiError:
    return ApiError(403, "forbidden", message)


def conflict(message: str, code: str = "conflict") -> ApiError:
    return ApiError(409, code, message)


def invalid(field: str, message: str) -> ApiError:
    return ApiError(422, "validation_error", message, {field: [message]})


# Friendly messages for constraints that guard against races the checks before them can't see.
CONSTRAINTS = {
    "uq_users_email_lower": ("email", "This email is already used."),
    "uq_employees_workspace_code": ("code", "This employee code is already used."),
    "uq_employees_workspace_id_user_id": ("user_id", "That account is already linked to another employee."),
    "uq_projects_workspace_code": ("code", "This project code is already used."),
    "uq_departments_workspace_name": ("name", "A department with this name already exists."),
    "uq_positions_workspace_name": ("name", "A position with this name already exists."),
    "uq_leave_types_workspace_name": ("name", "A leave type with this name already exists."),
    "uq_roles_workspace_name": ("name", "A role with this name already exists."),
    "uq_holidays_workspace_id_date": ("date", "There is already a holiday on this date."),
    "uq_attendance_stations_workspace_name": ("name", "A station with this name already exists."),
    "uq_telegram_destinations_workspace_name": ("name", "A destination with this name already exists."),
    "uq_folders_sibling_name": ("name", "A folder with this name already exists here."),
    "uq_attendance_records_employee_id_work_date": (None, "Attendance is already recorded for this day."),
    "ck_leave_balances_not_overdrawn": (None, "There aren't enough leave days left."),
    "uq_document_links_target": (None, "This document is already attached."),
}


def install(app: FastAPI, closed: Callable[[str], bool]) -> None:
    """`closed` tells which addresses are out of use right now."""

    def reply(request: Request, status: int, code: str, message: str, fields=None) -> JSONResponse:
        detail = ErrorDetail(code=code, message=message, fields=fields, request_id=request.state.request_id)
        return JSONResponse({"error": detail.model_dump(exclude_none=True)}, status)

    @app.middleware("http")
    async def request_id(request: Request, call_next):
        request.state.request_id = uuid.uuid4().hex[:12]
        try:
            if closed(request.url.path):
                message = "The system is being restored. Try again in a few minutes."
                response = reply(request, 503, "maintenance", message)
                response.headers["Retry-After"] = "30"
            else:
                response = await call_next(request)
        except Exception:
            log.exception("Unhandled error %s %s [%s]", request.method, request.url.path, request.state.request_id)
            response = reply(request, 500, "server_error", "Something went wrong. Try again.")
        response.headers["X-Request-ID"] = request.state.request_id
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Cache-Control", "no-store")
        return response

    @app.exception_handler(ApiError)
    async def api_error(request: Request, exc: ApiError):
        return reply(request, exc.status, exc.code, exc.message, exc.fields)

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc: HTTPException):
        message = {404: "Not found.", 405: "Method not allowed."}.get(exc.status_code, str(exc.detail))
        return reply(request, exc.status_code, f"http_{exc.status_code}", message)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError):
        fields: dict[str, list[str]] = {}
        for err in exc.errors():
            name = ".".join(str(p) for p in err["loc"][1:]) or "body"
            fields.setdefault(name, []).append(err["msg"].removeprefix("Value error, "))
        first = next(iter(fields.items()), ("", ["Some fields are not valid."]))
        return reply(
            request, 422, "validation_error", f"{first[0]}: {first[1][0]}" if first[0] else first[1][0], fields
        )

    @app.exception_handler(IntegrityError)
    async def integrity_error(request: Request, exc: IntegrityError):
        name = getattr(getattr(exc.orig, "diag", None), "constraint_name", None) or ""
        if name in CONSTRAINTS:
            field, message = CONSTRAINTS[name]
            return reply(request, 409, "conflict", message, {field: [message]} if field else None)
        log.warning("Constraint %s violated on %s [%s]", name, request.url.path, request.state.request_id)
        if name.startswith("fk_"):
            return reply(request, 409, "in_use", "Other records still use this, so it can't be changed or deleted.")
        return reply(request, 409, "conflict", "That conflicts with existing data. Refresh and try again.")
