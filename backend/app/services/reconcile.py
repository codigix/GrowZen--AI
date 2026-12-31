"""A send whose answer was lost: was it taken or not?

A time-out or a server error leaves that open. The item is held as "unknown", Google is read, and nothing is sent again meanwhile. Found on Google: it is marked done. Still not
there after several looks: it goes back to a person, who approves it again. It is never resent by itself."""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import release_connection
from ..models import AgentTask, Business, Notification, Post, Review
from . import gbp
from .activity import log

logger = logging.getLogger(__name__)
KINDS = ("gbp_post", "gbp_photo", "review_reply")
FIRST_LOOK = timedelta(minutes=2)
BETWEEN = timedelta(minutes=5)
LOOKS = 3                          # reads that do not find it before a person is asked
GIVE_UP = timedelta(hours=24)      # Google could not be read at all for this long


def lost(exc: Exception) -> bool:
    """The request may have reached Google: its answer never came, or was a server error."""
    if isinstance(exc, (httpx.ConnectError, httpx.ConnectTimeout)):
        return False  # never left this server
    return isinstance(exc, (httpx.TimeoutException, httpx.TransportError)) or getattr(exc, "status", None) in (500, 502, 504)


def hold(task: AgentTask, exc: Exception) -> None:
    now = datetime.now(timezone.utc).isoformat()
    task.status, task.result = "unknown", {"error": str(exc)[:500] or type(exc).__name__, "since": now, "looked_at": now, "looks": 0,
                                           "note": "Google did not answer, so it is being checked before anything is sent again."}


def open_for(db: Session, task: AgentTask) -> bool:
    """Another attempt at the same post or review is still unresolved."""
    key = {"review_reply": "review_id", "gbp_post": "post_id"}.get(task.kind)
    if not key:
        return False
    return any((t.detail or {}).get(key) == (task.detail or {}).get(key)
               for t in db.scalars(select(AgentTask).where(AgentTask.business_id == task.business_id, AgentTask.kind == task.kind, AgentTask.status == "unknown", AgentTask.id != task.id)))


def _made_after(item: dict[str, Any], since: datetime) -> bool:
    made = gbp._google_time(item.get("createTime"))
    return made is not None and made >= since - timedelta(minutes=10)


def _find(client: Any, account: str, location: str, kind: str, want: dict[str, Any], since: datetime) -> dict[str, Any] | None:
    if kind == "gbp_post":
        return next((x for x in client.local_posts(account, location) if (x.get("summary") or "").strip() == want["text"] and _made_after(x, since)), None)
    if kind == "review_reply":
        for x in client.reviews(account, location):
            if (x.get("reviewId") or (x.get("name") or "").rsplit("/", 1)[-1]) == want["review_id"]:
                return x if ((x.get("reviewReply") or {}).get("comment") or "").strip() == want["text"] else None
        return None
    return next((x for x in client.media(account, location) if _made_after(x, since) and (x.get("locationAssociation") or {}).get("category") == want["category"]), None)


def run(db: Session) -> int:
    """Look up every unresolved item that is due. Returns how many were settled."""
    from . import agent
    now = datetime.now(timezone.utc)
    settled = 0
    for t in list(db.scalars(select(AgentTask).where(AgentTask.status == "unknown", AgentTask.kind.in_(KINDS)).order_by(AgentTask.id).limit(50))):
        if t.id in agent._SENDING:
            continue  # this server is sending it right now
        res, d = dict(t.result or {}), t.detail or {}
        since, looked = datetime.fromisoformat(res.get("since") or now.isoformat()), datetime.fromisoformat(res.get("looked_at") or now.isoformat())
        if now - looked < (FIRST_LOOK if not res.get("looks") else BETWEEN):
            continue
        b = db.get(Business, t.business_id)
        p = db.get(Post, d.get("post_id")) if t.kind == "gbp_post" else None
        r = db.get(Review, d.get("review_id")) if t.kind == "review_reply" else None
        found, read = None, False
        if b is not None and b.connection and b.gbp_account and b.gbp_location:
            want = {"text": gbp.post_summary(p.body).strip() if p else (d.get("text") or (r.reply_text if r else "") or "").strip(),
                    "review_id": r.external_id if r else None, "category": d.get("category")}
            client, account, location = gbp.GbpClient(b.connection), b.gbp_account, b.gbp_location
            release_connection(db)  # reading Google takes a while
            try:
                found, read = _find(client, account, location, t.kind, want, since), True
            except Exception as exc:  # noqa: BLE001 - looked at again later
                logger.warning("Could not check item %s on Google: %s", t.id, exc)
        if found:
            t.status, t.applied_at, t.result = "applied", now, {"confirmed": True, "note": "Google's answer was lost, but it is on the profile."}
            if p is not None:
                p.status, p.external_id, p.published_at = "published", found.get("name"), now
            if r is not None:
                r.reply_status, r.replied_at = "posted", now
            log(db, "system", "task_confirmed_on_google", t.business_id, task_id=t.id)
            settled += 1
        else:
            looks = int(res.get("looks") or 0) + (1 if read else 0)
            if looks >= LOOKS or now - since > GIVE_UP:
                why = ("Google did not answer and does not show it. Look at your profile, then approve it again." if read
                       else "Google could not be read to check it. Look at your profile before approving it again.")
                from . import approvals
                approvals.send_back(db, t, why)
                db.add(Notification(business_id=t.business_id, owner_id=b.owner_id if b else None, kind="publish_failed", title=f"Check and approve again: {t.title[:110]}", body=why, link="/gmb-automation"))
                log(db, "system", "task_not_found_on_google", t.business_id, task_id=t.id)
                settled += 1
            else:
                t.result = res | {"looks": looks, "looked_at": now.isoformat()}
        db.commit()
    return settled
