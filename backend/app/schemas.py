"""Shapes shared by several endpoints. They match frontend/lib/api/types.ts."""

import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, Field, model_validator

from app.core.api import In, Out, Ref

Latitude = Annotated[float, Field(ge=-90, le=90)]
Longitude = Annotated[float, Field(ge=-180, le=180)]
Radius = Annotated[int, Field(ge=20, le=5000)]
Action = Literal["check_in", "check_out"]


def _time(value: str) -> str:
    try:
        if len(value) == 5 and datetime.strptime(value, "%H:%M"):
            return value
    except ValueError:
        pass
    raise ValueError("Enter a time such as 08:00.")


TimeText = Annotated[str, AfterValidator(_time)]


class AttendanceSettings(In):
    qr_enabled: bool = False
    qr_required: bool = False
    qr_mode: Literal["static", "dynamic"] = "dynamic"
    qr_interval_seconds: Annotated[int, Field(ge=15, le=300)] = 30
    gps_required: bool = False
    multiple_locations: bool = False
    latitude: Latitude | None = None
    longitude: Longitude | None = None
    radius_m: Radius = 150
    allow_corrections: bool = True

    @model_validator(mode="after")
    def consistent(self):
        if self.qr_required and not self.qr_enabled:
            raise ValueError("Turn on QR attendance before requiring it.")
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Enter both the latitude and the longitude.")
        if self.gps_required and not self.multiple_locations and self.latitude is None:
            raise ValueError("Enter the office position before turning on the location check.")
        return self


class EmployeeRef(Ref):
    code: str


class AttendanceDay(Out):
    id: uuid.UUID | None
    employee: EmployeeRef
    date: date
    status: str
    check_in_at: datetime | None
    check_out_at: datetime | None
    check_in_station: str | None
    check_out_station: str | None
    worked_minutes: int
    late_minutes: int
    early_minutes: int
    excused_minutes: int
    note: str | None = None
    corrected: bool
    can_correct: bool


class AttendanceSummary(Out):
    expected: int
    present: int
    late: int
    on_leave: int
    absent: int
    can_record: bool
