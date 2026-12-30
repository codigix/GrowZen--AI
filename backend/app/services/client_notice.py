"""Tells the client what was changed on their Google profile, separately from any other mail (Google asks third parties to do so within 48 hours of a change).

Off until switched on for a business, and needs the client's email. One email a day at most, listing every change since the last one. Nothing from before the switch is sent."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import release_connection
from ..models import ActivityLog, AgentTask, Business
from . import localtime
from .notify import send_email

EVERY = timedelta(hours=20)
DONE = {"gbp_post": "A post was published", "gbp_photo": "A photo was added", "review_reply": "A reply to a review was posted", "profile_edit": "The profile details were updated"}
EDITS = {
    "gbp_address_updated": "The address was changed", "gbp_attributes_updated": "Business attributes were changed", "gbp_categories_updated": "The categories were changed",
    "gbp_service_area_updated": "The service area was changed", "gbp_media_added": "A photo or video was added", "gbp_media_deleted": "A photo or video was removed",
    "gbp_post_edited": "A post was edited", "gbp_post_deleted": "A post was removed", "gbp_reply_deleted": "A review reply was removed",
    "gbp_manager_added": "A profile manager was added", "gbp_manager_removed": "A profile manager was removed", "gbp_public_applied": "Profile details were updated",
}


def mail_ready() -> bool:
    s = get_settings()
    return bool(s.smtp_host and s.smtp_from)


def newest(db: Session) -> int:
    return db.scalar(select(func.max(ActivityLog.id))) or 0


def changes(db: Session, b: Business, after: int) -> tuple[list[str], int]:
    """The lines of the changes logged after `after`, and the last log row looked at."""
    lines, last = [], after
    rows = db.scalars(select(ActivityLog).where(ActivityLog.business_id == b.id, ActivityLog.id > after,
                                                ActivityLog.action.in_(("task_applied", "task_confirmed_on_google", *EDITS))).order_by(ActivityLog.id).limit(100))
    for a in rows:
        last = a.id
        what = EDITS.get(a.action)
        if what is None:
            t = db.get(AgentTask, (a.detail or {}).get("task_id"))
            what = DONE.get(t.kind) if t is not None else None
        if what:
            at = a.created_at if a.created_at.tzinfo else a.created_at.replace(tzinfo=timezone.utc)
            lines.append(f"- {at.astimezone(localtime.tz_of(b)):%d %b, %H:%M}: {what}")
    return lines, last


def send_due(db: Session) -> int:
    from . import autopilot
    if not mail_ready():
        return 0
    now, sent = datetime.now(timezone.utc), 0
    for b in list(db.scalars(select(Business).where(Business.contact_email.is_not(None), Business.contact_email != ""))):
        st = autopilot.settings(b)
        if not st["client_notice"]:
            continue
        before = st["client_notice_sent_at"]
        if before and now - datetime.fromisoformat(before) < EVERY:
            continue
        lines, last = changes(db, b, int(st["client_notice_after"]))
        if not lines:
            continue
        to, name = b.contact_email, b.name
        body = f"Hello,\n\nThese changes were made on the Google Business Profile of {name}:\n\n" + "\n".join(lines) + "\n\nIf any of them was not expected, reply to this email.\n"
        release_connection(db)  # sending mail takes a while
        if not send_email(to, f"Changes to your Google profile: {name}", body):
            continue  # tried again at the next run
        b.autopilot = {**(b.autopilot or {}), "client_notice_after": last, "client_notice_sent_at": now.isoformat()}
        db.commit()
        sent += 1
    return sent
