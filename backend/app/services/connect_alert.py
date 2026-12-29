"""Asks the owner to connect the website, outside the autopilot page: a bell notification and one email.

Sent when the problem tracker has problems that wait for the website connection. At most once every REPEAT_DAYS days per project, and only when the number of waiting
problems is not already covered by an alert the owner has not read yet.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Business, Notification

logger = logging.getLogger("seo.connect_alert")
KIND = "connect_site"
REPEAT_DAYS = 7
LINK = "/project-settings?connect=1"


def ask(db: Session, b: Business, waiting: int) -> bool:
    """Notify (and email, when mail is set up) that `waiting` problems need the website connection. True when an alert was made."""
    if waiting <= 0:
        return False
    since = datetime.now(timezone.utc) - timedelta(days=REPEAT_DAYS)
    last = db.scalar(select(Notification).where(Notification.business_id == b.id, Notification.kind == KIND).order_by(Notification.id.desc()).limit(1))
    if last is not None and (last.created_at is None or last.created_at.replace(tzinfo=last.created_at.tzinfo or timezone.utc) >= since):
        return False
    title = f"{waiting} SEO problem{'s' if waiting != 1 else ''} on {b.name} can be fixed once the website is connected"
    body = "The agent has a fix ready but cannot reach the site's code. Connect the website (GitHub is the recommended way; GitLab, Netlify, FTP, SFTP and WordPress also work). The steps are shown one by one."
    n = Notification(business_id=b.id, owner_id=b.owner_id, kind=KIND, title=title, body=body, link=LINK, read=False, emailed=False)
    db.add(n)
    db.commit()
    s = get_settings()
    if s.smtp_host and s.smtp_from:
        try:
            from .notify import _recipient, send_email
            to = _recipient(db, b)
            if to and send_email(to, title, f"{body}\n\nOpen: {s.frontend_url.rstrip('/')}{LINK}"):
                n.emailed = True
                db.commit()
        except Exception:  # noqa: BLE001 - the bell notification stays; mail trouble is not the run's problem
            logger.warning("Connect-site email for project %s was not sent", b.id, exc_info=True)
    return True
