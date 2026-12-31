"""Asking customers for a Google review by email.

The rules: only customers who agreed to be written to; everyone gets the same link, to Google's own form, whatever they may think (no review gating, no reward); one reminder at most; a stop link
in every email, and an address that used it is never written to again. Emails are queued and the scheduler sends a few a day (`pace`), so that reviews come in steadily: many at once can look bought,
and Google removes those.
"""
import hashlib
import hmac
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Business, Review, ReviewRequest
from .notify import send_email

log = logging.getLogger("seo.review_requests")

REMIND_AFTER = timedelta(days=3)
ASK_AGAIN_AFTER = timedelta(days=90)
DAILY_LIMIT = 100  # emails a business may send in 24 hours
PER_PASS = 20
PACE, PACE_KNOWN, KNOWN = 5, 10, 50  # first requests in 24 hours, and how many once the profile has KNOWN reviews
EMAIL = re.compile(r"[^@\s,;<>\"]+@[^@\s,;<>\"]+\.[^@\s,;<>\"]+")
PRIVATE = ("localhost", "127.0.0.1", "192.168.", "//10.", "172.16.")


def pace(b: Business) -> int:
    """How many customers are asked in a day."""
    return PACE_KNOWN if int(b.review_count or 0) >= KNOWN else PACE


def not_ready() -> str | None:
    """Why no email can go out at all, or None."""
    s = get_settings()
    if not (s.smtp_host and s.smtp_from):
        return "Email is not set up on the server yet (SMTP_HOST and SMTP_FROM)."
    if any(x in s.site_url for x in PRIVATE):
        return "The link to stop these emails points to a private address, so customers could not open it. Set PUBLIC_SITE_URL to your live website."
    return None


def stop_token(request_id: int) -> str:
    mac = hmac.new(get_settings().secret_key.encode(), f"review-stop:{request_id}".encode(), hashlib.sha256).hexdigest()[:16]
    return f"{request_id}-{mac}"


def from_stop_token(db: Session, token: str) -> ReviewRequest | None:
    head = token.split("-", 1)[0]
    if not head.isdigit() or not hmac.compare_digest(stop_token(int(head)), token):
        return None
    return db.get(ReviewRequest, int(head))


def add(db: Session, b: Business, people: list[dict[str, str]], actor: str) -> dict[str, Any]:
    added, skipped = 0, []
    now = datetime.now(timezone.utc)
    for p in people:
        email = (p.get("email") or "").strip().lower()
        name = " ".join((p.get("name") or "").split())[:160] or None
        if len(email) > 254 or not EMAIL.fullmatch(email):
            skipped.append({"email": email[:80], "why": "not an email address"})
            continue
        row = db.scalar(select(ReviewRequest).where(ReviewRequest.business_id == b.id, ReviewRequest.email == email))
        if row is not None:
            if row.status == "opted_out":
                skipped.append({"email": email, "why": "asked not to be written to"})
                continue
            if row.status == "queued" or (row.sent_at and now - row.sent_at < ASK_AGAIN_AFTER):
                skipped.append({"email": email, "why": "already asked in the last 90 days"})
                continue
        else:
            row = ReviewRequest(business_id=b.id, email=email)
            db.add(row)
        row.name, row.status, row.consent_by, row.sent_at, row.reminded_at, row.error = name, "queued", actor, None, None, None
        db.flush()
        added += 1
    db.commit()
    return {"added": added, "skipped": skipped}


def message(b: Business, row: ReviewRequest, reminder: bool) -> tuple[str, str]:
    from ..routers.review_link import share_url
    s = get_settings()
    link = share_url(b)
    stop = f"{s.site_url}{s.api_prefix}/public/review/stop/{stop_token(row.id)}"
    hello = f"Hi {row.name}," if row.name else "Hi,"
    ask = "A gentle reminder: if you have a minute, we would be glad to hear how it went." if reminder else "Thank you for choosing us. Would you share your experience in a short Google review? It takes about a minute."
    subject = f"{'Reminder: ' if reminder else ''}How was your visit to {b.name}?"
    return subject, f"{hello}\n\n{ask}\n\n{link}\n\nThank you,\n{b.name}\n\n--\nTo stop these emails: {stop}"


def _reviewed(db: Session, row: ReviewRequest) -> bool:
    """A review under the same name has arrived since we asked, so no reminder is sent."""
    if not row.name or not row.sent_at:
        return False
    return bool(db.scalar(select(func.count(Review.id)).where(Review.business_id == row.business_id, func.lower(Review.author) == row.name.lower(), Review.review_date >= row.sent_at.date())))


def _sent_today(db: Session, business_id: int, since: datetime) -> int:
    count = lambda col: db.scalar(select(func.count(ReviewRequest.id)).where(ReviewRequest.business_id == business_id, col >= since)) or 0  # noqa: E731
    return count(ReviewRequest.sent_at) + count(ReviewRequest.reminded_at)


def send_due(db: Session, limit: int = PER_PASS) -> int:
    """Send what is waiting: first requests, then the single reminder. Each is saved as soon as it is sent, so a later failure cannot send it twice."""
    if not_ready():
        return 0
    now = datetime.now(timezone.utc)
    first: list[ReviewRequest] = []
    for bid in list(db.scalars(select(ReviewRequest.business_id).where(ReviewRequest.status == "queued").group_by(ReviewRequest.business_id).order_by(func.min(ReviewRequest.id)))):
        b = db.get(Business, bid)
        asked = db.scalar(select(func.count(ReviewRequest.id)).where(ReviewRequest.business_id == bid, ReviewRequest.sent_at >= now - timedelta(hours=24))) or 0
        if b is not None and (room := pace(b) - asked) > 0:  # the others wait for tomorrow, and hold up no other business
            first += db.scalars(select(ReviewRequest).where(ReviewRequest.business_id == bid, ReviewRequest.status == "queued").order_by(ReviewRequest.id).limit(room))
    again = list(db.scalars(select(ReviewRequest).where(ReviewRequest.status == "sent", ReviewRequest.sent_at <= now - REMIND_AFTER).order_by(ReviewRequest.sent_at).limit(limit)))
    n = 0
    for row in [*first, *again][:limit]:
        b = db.get(Business, row.business_id)
        if b is None or b.status == "paused" or _sent_today(db, row.business_id, now - timedelta(hours=24)) >= DAILY_LIMIT:
            continue
        reminder = row.status == "sent"
        if reminder and _reviewed(db, row):
            row.status, row.reminded_at = "reminded", None  # nothing more to send
            db.commit()
            continue
        subject, body = message(b, row, reminder)
        try:
            ok = send_email(row.email, subject, body, reply_to=b.contact_email or None)
        except Exception as exc:  # noqa: BLE001 - one bad address must not stop the others
            ok = False
            row.error = str(exc)[:300]
            log.warning("Review request %s was not sent: %s", row.id, exc)
        if reminder:
            row.status, row.reminded_at = "reminded", now if ok else None  # one try only: never a second reminder
        else:
            row.status, row.sent_at = ("sent", now) if ok else ("failed", None)
        db.commit()
        n += int(ok)
    return n


def rows(db: Session, b: Business) -> list[dict[str, Any]]:
    found = db.scalars(select(ReviewRequest).where(ReviewRequest.business_id == b.id).order_by(ReviewRequest.id.desc()).limit(300))
    iso = lambda d: d.isoformat() if d else None  # noqa: E731
    return [{"id": r.id, "name": r.name, "email": r.email, "status": r.status, "sent_at": iso(r.sent_at), "reminded_at": iso(r.reminded_at), "error": r.error} for r in found]
