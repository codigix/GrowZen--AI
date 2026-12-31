"""Reports for the Google Business Profile: one month in figures and words, who it was sent to, and the same thing as PDF, CSV or email (see services/gbp_report.py).

GET    /businesses/{id}/gbp/reports/overview?month=YYYY-MM   the month (without one: the newest month with figures), and the send history
GET    /businesses/{id}/gbp/reports/file.pdf | file.csv      the same report as a file
PUT    /businesses/{id}/gbp/reports/words                    keep an own text for the month ({month, text}); an empty text goes back to the one made from the figures
POST   /businesses/{id}/gbp/reports/words/ai                 let the AI write it ({month})
POST   /businesses/{id}/gbp/reports/send                     email the PDF report ({month, to}); needs SMTP
"""
import re
import smtplib
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..config import get_settings
from ..db import get_db, release_connection
from ..deps import get_business
from ..models import ActivityLog, Business
from ..services import ai, gbp_report
from ..services.activity import log
from ..services.growth_plan import RateLimit
from ..services.notify import send_email

router = APIRouter(prefix="/businesses/{business_id}/gbp/reports", tags=["gbp-reports"])
_ai_limit = RateLimit(20, name="gbp_report_words")
MONTH = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _month(m: str | None, db: Session, b: Business) -> str:
    if not m:
        from ..services import report_filter  # noqa: PLC0415
        f = report_filter.current()
        if f.has_period:
            m = f.end.strftime("%Y-%m")  # the month the chosen period ends in
    m = m or gbp_report.latest_month(db, b)
    if not MONTH.match(m) or m > date.today().strftime("%Y-%m"):
        raise HTTPException(422, "Month must look like 2026-11 and not be in the future.")
    return m


def history(db: Session, b: Business, limit: int = 10) -> list[dict]:
    q = select(ActivityLog).where(ActivityLog.business_id == b.id, ActivityLog.action.in_(("report_sent", "report_built"))).order_by(ActivityLog.created_at.desc()).limit(limit)
    return [{"at": a.created_at.isoformat(), "by": a.actor, "month": (a.detail or {}).get("month"), "to": (a.detail or {}).get("to"), "emailed": a.action == "report_sent"} for a in db.scalars(q)]


@router.get("/overview")
def overview(month: str | None = None, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    m = _month(month, db, b)
    s = get_settings()
    return {"report": gbp_report.build(db, b, m), "history": history(db, b), "can_email": bool(s.smtp_host and s.smtp_from), "ai_ready": ai.is_configured(), "recipient": b.contact_email, "linked": bool(b.gbp_location)}


def _file(content: bytes, media: str, b: Business, m: str, ext: str) -> Response:
    name = re.sub(r"[^A-Za-z0-9 _-]+", "", b.name).strip() or "report"
    return Response(content, media_type=media, headers={"Content-Disposition": f'attachment; filename="{name}-{m}.{ext}"'})


@router.get("/file.pdf")
def file_pdf(month: str | None = None, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    m = _month(month, db, b)
    return _file(gbp_report.pdf(gbp_report.build(db, b, m)), "application/pdf", b, m, "pdf")


@router.get("/file.csv")
def file_csv(month: str | None = None, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    m = _month(month, db, b)
    return _file(gbp_report.csv_bytes(gbp_report.build(db, b, m)), "text/csv; charset=utf-8", b, m, "csv")


class WordsIn(BaseModel):
    month: str
    text: str = Field(default="", max_length=1500)


@router.put("/words")
def keep_words(body: WordsIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    m = _month(body.month, db, b)
    gbp_report.save_words(db, b, m, " ".join(body.text.split()) or None, False, gbp_report.build(db, b, m))
    log(db, user.name, "report_words_saved", b.id, month=m)
    db.commit()
    return gbp_report.build(db, b, m)


class MonthIn(BaseModel):
    month: str


@router.post("/words/ai")
def write_words(body: MonthIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    m = _month(body.month, db, b)
    if not ai.is_configured():
        raise HTTPException(503, "AI is not set up on the server, so nothing can be written.")
    if not _ai_limit.hit(user.id):
        raise HTTPException(429, "Too many requests: each one uses the AI service. Try again in a while.")
    report = gbp_report.build(db, b, m)
    release_connection(db)  # nothing is read while the AI writes
    try:
        text = gbp_report.ai_words(report)
    except ai.AiUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(502, str(exc)) from exc
    gbp_report.save_words(db, b, m, text, True, report)
    log(db, user.name, "report_words_saved", b.id, month=m, ai=True)
    db.commit()
    return gbp_report.build(db, b, m)


class SendIn(BaseModel):
    month: str | None = None
    to: str | None = Field(default=None, max_length=254)


def _mail_reason(exc: Exception) -> str:
    if isinstance(exc, smtplib.SMTPAuthenticationError):
        return "The mail server did not accept the user name or password."
    if isinstance(exc, smtplib.SMTPRecipientsRefused):
        return "The mail server refused this address."
    if isinstance(exc, OSError) and not isinstance(exc, smtplib.SMTPException):
        return "The mail server could not be reached. Try again in a few minutes."
    return str(exc)[:160]


@router.post("/send")
def send(body: SendIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    m = _month(body.month, db, b)
    to = (body.to or b.contact_email or "").strip()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", to):
        raise HTTPException(422, "Enter the email address to send the report to.")
    s = get_settings()
    if not (s.smtp_host and s.smtp_from):
        raise HTTPException(503, "Email is not set up on the server yet (SMTP_HOST and SMTP_FROM).")
    report = gbp_report.build(db, b, m)
    try:
        sent = send_email(to, f"{b.name}: your Google profile report for {report['title']}", report["words"], [(f"{b.name}-{m}.pdf", gbp_report.pdf(report), "application/pdf")])
    except Exception as exc:  # noqa: BLE001 - SMTP errors vary; the person needs the reason, not a stack trace
        raise HTTPException(502, f"The email could not be sent. {_mail_reason(exc)}") from exc
    if not sent:
        raise HTTPException(502, "The email could not be sent. Check the SMTP settings.")
    log(db, user.name, "report_sent", b.id, month=m, to=to)
    db.commit()
    return {"sent": True, "to": to}
