"""Who approved exactly what for Google, when, and until when.

Every approval writes one record holding the content as it was approved. Before anything is sent, the content is compared with the newest record: if it changed afterwards, or the
scheduled time was missed by more than the grace period, nothing is sent and the item waits for a person again. Records are only ever added."""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import AgentTask, Approval, Business, Post, Review

KINDS = ("gbp_post", "gbp_photo", "review_reply", "profile_edit")
CONSENT = "v2: Publish exactly this content on Google for this business. A post's picture is also added to the profile's Photos."
GRACE = timedelta(days=2)
POST_FIELDS = ("post_type", "title", "body", "cta_type", "cta_url", "image_url", "starts_on", "ends_on", "start_time", "end_time", "coupon_code", "redeem_url", "terms")


def content(db: Session, task: AgentTask) -> dict[str, Any]:
    """What would reach Google if the item were sent now."""
    d = task.detail or {}
    b = db.get(Business, task.business_id)
    out: dict[str, Any] = {"location": b.gbp_location if b else None}
    if task.kind == "gbp_post":
        p = db.get(Post, d.get("post_id"))
        out |= {k: (None if (v := getattr(p, k, None)) in (None, "") else str(v)) for k in POST_FIELDS}
        hosted = d.get("hosted") or {}
        if hosted and out["image_url"] == hosted.get("to"):  # the same picture, moved to an address Google can read while it was being sent
            out["image_url"] = hosted.get("from")
    elif task.kind == "review_reply":
        r = db.get(Review, d.get("review_id"))
        out |= {"review_id": d.get("review_id"), "text": d.get("text") or (r.reply_text if r else None)}
    elif task.kind == "gbp_photo":
        out |= {k: d.get(k) for k in ("hash", "file", "category")}
    else:
        out |= {"changes": d.get("changes")}
    return out


def _hash(payload: dict[str, Any]) -> str:
    return hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()


def record(db: Session, task: AgentTask, actor: str, publish_at: datetime | None = None) -> None:
    """Add the record of one approval (the caller commits)."""
    if task.kind not in KINDS:
        return
    now = datetime.now(timezone.utc)
    payload = content(db, task)
    db.add(Approval(business_id=task.business_id, task_id=task.id, kind=task.kind, payload=payload, payload_hash=_hash(payload), approved_by=actor[:160],
                    approved_at=now, publish_at=publish_at, expires_at=max(publish_at or now, now) + GRACE, consent=CONSENT))


def _differs(db: Session, task: AgentTask, rec: Approval) -> bool:
    now_ = content(db, task)
    if task.kind == "gbp_post" and not rec.payload.get("image_url"):
        now_["image_url"] = None  # approved without a picture: the publisher adds one while sending
    return _hash(now_) != rec.payload_hash


def changed(db: Session, tasks: list[AgentTask]) -> set[int]:
    """The ids of the approved items that are no longer what was approved: at their time they are held back for a new yes. The pages say so before that."""
    waiting = [t for t in tasks if t.kind in KINDS and t.status == "scheduled"]
    if not waiting:
        return set()
    latest = {r.task_id: r for r in db.scalars(select(Approval).where(Approval.task_id.in_([t.id for t in waiting])).order_by(Approval.id))}
    return {t.id for t in waiting if t.id in latest and _differs(db, t, latest[t.id])}


def problem(db: Session, task: AgentTask, scheduled: bool) -> str | None:
    """Why the approval no longer covers this item, or None. An item approved before records existed has none and is left as it was."""
    if task.kind not in KINDS:
        return None
    db.flush()
    rec = db.scalar(select(Approval).where(Approval.task_id == task.id).order_by(Approval.id.desc()).limit(1))
    if rec is None:
        return None
    if _differs(db, task, rec):
        return "It was changed after it was approved, so it was not sent. Check it and approve again."
    expires = rec.expires_at if rec.expires_at.tzinfo else rec.expires_at.replace(tzinfo=timezone.utc)
    if scheduled and datetime.now(timezone.utc) > expires:
        return "Its approval expired before it could be sent. Check it and approve again."
    return None


def send_back(db: Session, task: AgentTask, why: str) -> None:
    """The item waits for a person again."""
    d = {k: v for k, v in (task.detail or {}).items() if k not in ("approved_by", "approved_at", "auto", "retry_at", "tries")}
    task.detail, task.status, task.decided_by, task.decided_at, task.result = d, "pending", None, None, {"note": why}
    if task.kind == "gbp_post":
        p = db.get(Post, d.get("post_id"))
        if p is not None and p.status != "published":
            p.status, p.approved_at, p.approved_by, p.scheduled_for = "draft", None, None, None


def history(db: Session, b: Business, limit: int = 100) -> list[dict[str, Any]]:
    rows = db.scalars(select(Approval).where(Approval.business_id == b.id).order_by(Approval.id.desc()).limit(limit))
    return [{"id": a.id, "task_id": a.task_id, "kind": a.kind, "approved_by": a.approved_by, "approved_at": a.approved_at.isoformat(), "expires_at": a.expires_at.isoformat(),
             "publish_at": a.publish_at.isoformat() if a.publish_at else None, "text": a.payload.get("body") or a.payload.get("text"), "image_url": a.payload.get("image_url"), "consent": a.consent} for a in rows]
