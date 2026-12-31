"""When something for a Google profile fails: a short code and the time are kept, and the person who runs the project is told in the bell and by email.

The same failure is told once in 24 hours, so a problem that lasts does not fill the inbox. Emails go to the project's owner (never to the client's contact address)."""
import logging
from datetime import datetime, timedelta, timezone

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import AppUser, Business, Notification
from .activity import log

logger = logging.getLogger("seo.failures")
QUIET = timedelta(hours=24)


def code(exc: BaseException | None) -> str:
    """A code to search for or quote: what kind of failure this was."""
    status = getattr(exc, "status", None)
    if status == 401:
        return "GOOGLE_SIGN_IN"
    if status:
        return f"GOOGLE_{status}"
    if isinstance(exc, httpx.TimeoutException):
        return "TIMEOUT"
    if isinstance(exc, httpx.TransportError):
        return "NETWORK"
    return "NOT_SENT"


def _owner_email(db: Session, b: Business) -> str | None:
    try:
        u = db.get(AppUser, int(b.owner_id)) if b.owner_id else None
    except (TypeError, ValueError):
        u = None
    if u:
        return u.email
    return None if b.owner_id else (get_settings().admin_email or None)  # a project without an owner is the administrator's


def alerts_to(db: Session, b: Business) -> str | None:
    """Where failure emails about this project go, or None when they cannot be sent."""
    s = get_settings()
    return _owner_email(db, b) if s.smtp_host and s.smtp_from else None


def tell(db: Session, b: Business, title: str, body: str, link: str, err: str = "", email: bool = True) -> Notification | None:
    """Bell and email, once in 24 hours for the same title. Never raises. The caller commits."""
    title = title[:255]
    since = datetime.now(timezone.utc) - QUIET
    if db.scalar(select(Notification.id).where(Notification.business_id == b.id, Notification.title == title, Notification.created_at >= since).limit(1)):
        return None
    n = Notification(business_id=b.id, owner_id=b.owner_id, kind="publish_failed", title=title, body=body, link=link)
    db.add(n)
    db.flush()
    if email:
        n.emailed = mail(_owner_email(db, b), title, body, link, err)
    return n


def mail(to: str | None, title: str, body: str, link: str, err: str = "") -> bool:
    s = get_settings()
    if not (to and s.smtp_host and s.smtp_from):
        return False
    from . import notify
    at = datetime.now(timezone.utc)
    try:
        return bool(notify.send_email(to, title, f"{body}\n\n" + (f"Error code: {err}\n" if err else "") + f"Time: {at:%d %b %Y %H:%M} UTC\n\nOpen it: {s.frontend_url.rstrip('/')}{link}", timeout=10))
    except Exception:  # noqa: BLE001 - the bell stays whatever happens to the email
        logger.warning("A failure email was not sent", exc_info=True)
        return False


def sync_failed(db: Session, b: Business, actor: str, exc: BaseException) -> None:
    """A sync did not finish: Sync History shows it with its code, and the owner is told. The caller has rolled back; this commits."""
    err, why = code(exc), str(exc)[:300] or type(exc).__name__
    log(db, actor, "gbp_sync_failed", b.id, error=why, code=err)
    tell(db, b, f"Google sync failed: {b.name}", why, "/gmb-profile/sync", err)
    db.commit()
