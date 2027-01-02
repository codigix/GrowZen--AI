"""Publishing without asking: off until the owner switches it on for one business, and only for the routine items.

Nothing skips the approval gate. An item that qualifies is approved in the owner's standing name ("auto: <who switched it on>"), so it is logged, shows who allowed it, and goes through the
same publisher as any other. What qualifies: a newly drafted post with no price, offer, link or number in it, and a reply to a new 5-star review with no complaint in it. Health businesses never qualify.
Switching it off (or Autopilot off) also stops what it had scheduled: those items go back to waiting for a person.
"""
import re
from datetime import datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import AgentTask, Business, Notification, Post, Review
from . import autopilot
from .activity import log

PREFIX = "auto: "
SETTING = {"gbp_post": "auto_posts", "review_reply": "auto_replies"}
HEALTH = re.compile(r"\b(clinic\w*|hospital\w*|doctor\w*|dr|dent\w*|derma\w*|medical|health\w*|onco\w*|cancer|surg\w*|physio\w*|diagnostic\w*|patholog\w*|pharmac\w*|therap\w*|psycholog\w*|psychiatr\w*|"
                    r"ayurved\w*|homeopath\w*|p(a)?ediatric\w*|gyn\w*|orthop\w*|nursing|skin|hair transplant)\b", re.I)
# Reviews a person must read before any answer: safety, legal, privacy, medical, money disputes, harassment, discrimination. Keyword based and English only.
HIGH_RISK = {
    "safety": r"\b(unsafe|danger\w*|injur\w*|accident\w*|fire|electric shock|food poisoning|unhygienic|assault\w*)\b",
    "legal": r"\b(police|court|lawyer\w*|legal|sue[ds]?|suing|fir|consumer forum|complaint filed)\b",
    "privacy": r"\b(privacy|personal (data|details|information)|leaked|without (my )?(consent|permission)|my (phone )?number|aadhaar)\b",
    "medical": r"\b(infection\w*|allerg\w*|side effects?|misdiagnos\w*|wrong (medicine|treatment|diagnosis)|bleeding)\b",
    "money dispute": r"\b(fraud\w*|scam\w*|cheat\w*|stole|theft|overcharg\w*|refund\w*|deposit not|charged twice)\b",
    "harassment or discrimination": r"\b(harass\w*|abus\w*|threat\w*|misbehav\w*|touched|racis\w*|caste\w*|discriminat\w*)\b",
}


def risk_flags(text: str | None) -> list[str]:
    return [name for name, pattern in HIGH_RISK.items() if re.search(pattern, text or "", re.I)]


# A person decides about money, promises, links and numbers.
SENSITIVE = re.compile(r"₹|\$|\brs\.?\s?\d|\binr\b|\d\s?%|https?://|www\.|\d{7,}|\b(offer\w*|discount\w*|free|sale|price\w*|cashback|coupon\w*|deal\w*|guarantee\w*|cure\w*|muft|chhoot)\b|मुफ़?्त|मोफत|छूट|सवलत|ऑफ़?र|फ्री|रुपय", re.I)
# A happy rating can still carry a complaint.
COMPLAINT = re.compile(r"\b(but|however|not|no|never|issue\w*|problem\w*|late|delay\w*|rude|worst|bad|poor|disappoint\w*|refund\w*|complain\w*|bakwa+s|beka+r|ghatiya|khara+b|nahi+n?|barba+d|dhok(h)?a|faltu|wahiyat|gand[aie]|vait|loot\w*)\b|n't\b|खराब|बेकार|घटिया|नहीं|नाही|धोखा|फसव|वाईट|बकवास|गंदा|महाग|महंगा|लूट", re.I)
# The lists above cannot catch everything, so a review is answered without asking only when it is empty or plain praise in English. Any other language goes to a person.
PRAISE = re.compile(r"\b(good|great|excellent|nice\w*|lov(e|ed|ely|ing)|best|amazing|awesome|superb|fantastic|wonderful|perfect\w*|beautiful\w*|happy|thank\w*|recommend\w*|friendly|helpful|satisfied|professional\w*)\b", re.I)
OTHER_SCRIPT = re.compile("[^\u0000-\u024f\u2000-\u2bff\ufe00-\ufe0f\U0001f000-\U0001faff]")


def plain_praise(body: str | None) -> bool:
    return not (body or "").strip() or bool(PRAISE.search(body) and not OTHER_SCRIPT.search(body))



def blocked(b: Business) -> str | None:
    """Why this business cannot publish without asking, or None."""
    words = " ".join([b.name or "", b.primary_category or "", *[str(c) for c in (b.secondary_categories or [])]])
    return "Health businesses always need approval: a wrong word about a patient or a treatment does real harm." if HEALTH.search(words) else None


def allowed(b: Business, kind: str) -> bool:
    st = autopilot.settings(b)
    return bool(st["enabled"] and not st["paused"] and st.get(SETTING.get(kind, ""), False) and autopilot.linked(b) and blocked(b) is None)


def mark(db: Session) -> int:
    """The newest task so far: only what is drafted after it may publish by itself (never the backlog)."""
    return db.scalar(select(func.max(AgentTask.id))) or 0


def _qualifies(db: Session, b: Business, t: AgentTask, since: datetime) -> bool:
    d = t.detail or {}
    from .preflight import Guard
    if Guard(db, b).risk(t)[0] != "low":
        return False  # high risk is always decided by a person
    if t.kind == "gbp_post":
        from . import picture_check, post_products
        p = db.get(Post, d.get("post_id"))
        if p is not None and p.image_url and p.ai_generated and not picture_check.passed(t, p):
            return False  # nobody looked at its picture yet: the next round does
        return not SENSITIVE.search(post_products.unproved(str(d.get("body") or ""), d))
    r = db.get(Review, d.get("review_id"))
    if r is not None and not plain_praise(r.body):
        return False
    if r is None or r.gone_at or r.rating != 5 or risk_flags(r.body) or COMPLAINT.search(r.body or "") or SENSITIVE.search(str(d.get("text") or "")):
        return False
    written = autopilot._aware(r.review_at) if r.review_at else None
    if (written.date() if written else r.review_date) is None or (written.date() if written else r.review_date) < since.date():
        return False  # written before auto-publish was switched on
    # A person turned down an earlier reply to this review: they want to see the next one.
    return not any((x.detail or {}).get("review_id") == r.id and x.status == "rejected" and not x.result
                   for x in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "review_reply", AgentTask.id != t.id)))


def run(db: Session, b: Business, after: int, finished: list[int] | None = None) -> int:
    """Approve the qualifying items drafted after `after`; or those of `finished`, posts of earlier days that are ready only now (post_care), when they were drafted after this was switched on. A post still goes out only at its time, so it can be taken back until then."""
    st = autopilot.settings(b)
    since = autopilot.parse_when(st.get("auto_since"))
    if since is None:
        return 0
    from . import post_care
    actor = PREFIX + (st.get("auto_by") or "owner")
    done: dict[str, int] = {}
    for t in list(db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.id > after if finished is None else AgentTask.id.in_(finished), AgentTask.status == "pending", AgentTask.kind.in_(tuple(SETTING))).order_by(AgentTask.id))):
        if finished is not None and not post_care.drafted_since(t, since):
            continue
        if not allowed(b, t.kind) or not _qualifies(db, b, t, since):
            continue
        t.detail = {**(t.detail or {}), "auto": True}
        try:
            autopilot.approve(db, b, t, actor)
        except autopilot.AutopilotError:
            continue
        log(db, actor, "auto_approved", b.id, task_id=t.id, kind=t.kind, status=t.status)
        if t.status != "failed":
            done[t.kind] = done.get(t.kind, 0) + 1
    if done:
        what = ", ".join(x for x in (f"{done['gbp_post']} post(s) scheduled" if done.get("gbp_post") else "", f"{done['review_reply']} review reply(ies) sent" if done.get("review_reply") else "") if x)
        db.add(Notification(business_id=b.id, owner_id=b.owner_id, kind="autopilot", title=f"Published without asking: {what}", body="Auto-publish is on for this business. Scheduled posts can still be taken back before their time.", link="/google-posts"))
    db.commit()
    return sum(done.values())


def summary(b: Business) -> dict[str, Any]:
    return {"blocked": blocked(b)}
