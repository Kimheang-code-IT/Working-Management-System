"""Dashboard and reports. Attendance only so far; both count the same days the attendance list shows."""

import io
from datetime import datetime, timedelta
from html import escape
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Response
from openpyxl import Workbook
from openpyxl.styles import Font
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy import select

from app.api.attendance import Filters, today_summary, visible_days
from app.core.api import Pages
from app.core.deps import Ctx, Member, allow
from app.core.errors import not_found
from app.models import AuditLog
from app.services.audit import audit

router = APIRouter(tags=["insights"])

FREE = ("holiday", "day_off")


@router.get("/dashboard")
def dashboard(ctx: Member) -> dict[str, Any]:
    attendance = None
    if ctx.can("attendance.view"):
        today = ctx.today()
        f = Filters(date_from=today - timedelta(days=11), date_to=today)
        by_date: dict[Any, list[dict]] = {}
        for d in visible_days(ctx, f):
            if d["status"] not in FREE:
                by_date.setdefault(d["date"], []).append(d)
        week = []
        for day in sorted(by_date)[-7:]:
            late = sum(d["status"] == "late" for d in by_date[day])
            present = sum(bool(d["check_in_at"]) for d in by_date[day]) - late
            absent = sum(d["status"] == "absent" for d in by_date[day])
            week.append({"date": day, "present": present, "late": late, "absent": absent})
        attendance = {**today_summary(ctx), "week": week}
    activity = []
    if ctx.can("audit.view"):
        rows = ctx.db.scalars(
            select(AuditLog)
            .where(AuditLog.workspace_id == ctx.workspace_id)
            .order_by(AuditLog.created_at.desc())
            .limit(8)
        )
        activity = [
            {
                "id": a.id,
                "actor": a.actor_name,
                "action": a.action,
                "entity_type": a.entity_type,
                "label": a.entity_label,
                "created_at": a.created_at,
            }
            for a in rows
        ]
    # These modules have no server side yet; null hides their part of the page.
    rest = dict.fromkeys(("projects", "tasks", "requests", "meetings"))
    return {**rest, "attendance": attendance, "activity": activity}


COLUMNS = [
    ("date", "Date", "date"),
    ("code", "Code", "text"),
    ("employee", "Employee", "text"),
    ("status", "Status", "status"),
    ("check_in_at", "Check-in", "datetime"),
    ("check_out_at", "Check-out", "datetime"),
    ("worked_minutes", "Minutes worked", "number"),
    ("late_minutes", "Minutes late", "number"),
    ("early_minutes", "Minutes left early", "number"),
]


def attendance_report(ctx: Ctx, type: str, f: Filters) -> dict[str, Any]:
    if type != "attendance":
        raise not_found("Report")
    ctx.require("attendance.view")
    days = visible_days(ctx, f, ctx.today() - timedelta(days=30))
    if not f.status:
        days = [d for d in days if d["status"] not in FREE]
    same = ("date", "status", "check_in_at", "check_out_at", "worked_minutes", "late_minutes", "early_minutes")
    return {
        "title": "Attendance",
        "columns": [{"key": k, "label": label, "type": t} for k, label, t in COLUMNS],
        "summary": [
            {"label": "Days recorded", "value": sum(bool(d["check_in_at"]) for d in days)},
            {"label": "Late", "value": sum(d["late_minutes"] > 0 for d in days)},
            {"label": "Absent", "value": sum(d["status"] == "absent" for d in days)},
            {"label": "Hours worked", "value": round(sum(d["worked_minutes"] for d in days) / 60)},
        ],
        "rows": [
            {**{k: d[k] for k in same}, "code": d["employee"]["code"], "employee": d["employee"]["name"]} for d in days
        ],
    }


Viewer = Annotated[Ctx, allow("reports.view")]


@router.get("/reports/{type}")
def report(type: str, ctx: Viewer, paging: Pages, f: Annotated[Filters, Depends()]):
    built = attendance_report(ctx, type, f)
    return {**paging.slice(built.pop("rows")), **built}


def shown(ctx: Ctx, value: Any, kind: str) -> str | int:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return f"{value.astimezone(ctx.tz):%Y-%m-%d %H:%M}"
    if kind == "status":
        return value.replace("_", " ").capitalize()
    return value if isinstance(value, int) else str(value)


@router.get("/reports/{type}/export")
def export(
    type: str, ctx: Viewer, format: Literal["xlsx", "pdf"], f: Annotated[Filters, Depends()], paging: Pages
) -> Response:
    ctx.require("reports.export")
    built = attendance_report(ctx, type, f)
    head = [label for _, label, _ in COLUMNS]
    rows = [[shown(ctx, r[k], t) for k, _, t in COLUMNS] for r in built["rows"]]
    out = io.BytesIO()
    if format == "xlsx":
        book = Workbook()
        sheet = book.active
        sheet.title = built["title"]
        sheet.append(head)
        for cell in sheet[1]:
            cell.font = Font(bold=True)
        for i, row in enumerate(rows, 2):
            for j, value in enumerate(row, 1):
                cell = sheet.cell(i, j, value)
                if isinstance(value, str):
                    cell.data_type = "s"  # a name such as "=1+1" is never run as a formula
        sheet.freeze_panes = "A2"
        for letter, width in zip("ABCDEFGHI", (12, 12, 26, 18, 18, 18, 15, 13, 18), strict=True):
            sheet.column_dimensions[letter].width = width
        book.save(out)
        media = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    else:
        styles = getSampleStyleSheet()
        title = f"{ctx.workspace.name}: {built['title']}"
        document = SimpleDocTemplate(out, pagesize=landscape(A4), title=title, leftMargin=30, rightMargin=30)
        table = Table([head, *rows], repeatRows=1)
        table.setStyle(
            TableStyle(
                [
                    ("FONTSIZE", (0, 0), (-1, -1), 8),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("LINEBELOW", (0, 0), (-1, -1), 0.25, colors.lightgrey),
                ]
            )
        )
        summary = "   ".join(f"{s['label']}: {s['value']}" for s in built["summary"])
        document.build(
            [Paragraph(escape(title), styles["Title"]), Paragraph(summary, styles["Normal"]), Spacer(1, 12), table]
        )
        media = "application/pdf"
    audit(ctx, "export", "report", None, f"{built['title']} ({'Excel' if format == 'xlsx' else 'PDF'})")
    ctx.db.commit()
    return Response(
        out.getvalue(), media_type=media, headers={"Content-Disposition": f'attachment; filename="{type}.{format}"'}
    )
