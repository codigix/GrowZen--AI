import logging
import threading
"""The AI agent: a planner turns audit results into tasks; workers draft the changes; a person
approves (or the playbook's autopilot rules do); approved tasks are applied through the APIs.

Nothing reaches Google or the website from here without passing `needs_approval` first.
"""
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..models import AgentTask, Business, Post, Review
from . import ai, copilot, gbp, locks
from .activity import log
from .playbook import get_playbook

IMPACT = {"critical": "High", "serious": "High", "warning": "Medium", "info": "Low"}
# Kinds that change what the public sees always ask, whatever the playbook says.
ALWAYS_ASK = {"profile_edit", "gbp_post", "review_reply", "gbp_photo"}  # whatever reaches Google needs a person's approval of that exact item, whatever the playbook says


def needs_approval(db: Session, kind: str, detail: dict[str, Any] | None = None) -> bool:
    if kind in ALWAYS_ASK:
        return True
    rules = get_playbook(db).approval_rules or {}
    if kind == "review_reply" and detail is not None:
        return bool(rules.get("review_reply_low" if (detail.get("rating") or 5) <= 3 else "review_reply_high", True))
    return bool(rules.get(kind, True))


def _task(db: Session, b: Business, agent: str, kind: str, title: str, impact: str, **detail: Any) -> AgentTask:
    waiting = select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == kind, AgentTask.status == "pending")
    about = next((k for k in ("review_id", "post_id") if detail.get(k) is not None), None)
    if about:  # the card of this very review or post, never of another with the same title; it takes the newest text
        existing = next((t for t in db.scalars(waiting.order_by(AgentTask.id.desc())) if (t.detail or {}).get(about) == detail[about]), None)
        if existing:
            existing.detail = {**{k: v for k, v in (existing.detail or {}).items() if k != "draft"}, **detail}
            return existing
    elif existing := db.scalar(waiting.where(AgentTask.title == title)):
        return existing
    t = AgentTask(business_id=b.id, agent=agent, kind=kind, title=title, impact=impact, detail=detail, requires_approval=needs_approval(db, kind, detail))
    db.add(t)
    return t


AREAS = {"technical": {"Technical", "Speed", "Performance"}, "onpage": {"On-page", "Structured data", "Crawlability", "Indexing", "Mobile", "Security", "Images", "Content", "Links"}, "gbp": {"GBP"}}


def reconcile(db: Session, b: Business, issues: list[dict[str, Any]], audited: list[str]) -> int:
    """Close the tasks whose issue the latest audit no longer reports: the fix was made and the audit confirms it.
    Only areas that were audited this time are touched, so a task is never closed by an audit that did not look."""
    areas = set().union(*(AREAS.get(k, set()) for k in audited)) if audited else set()
    if not areas:
        return 0
    norm = lambda x: " ".join(str(x or "").lower().split())  # noqa: E731
    still = {norm(i.get("title")) for i in issues} | {norm(i.get("code")) for i in issues if i.get("code")}
    n = 0
    for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.status.in_(("pending", "handoff")), AgentTask.kind.in_(("website_fix", "profile_edit")))):
        area = (t.detail or {}).get("area")
        if area in areas and norm(t.title) not in still and norm((t.detail or {}).get("code")) not in still:
            t.status = "resolved"
            t.result = {"verified": True, "note": "The latest audit no longer reports this issue.", "at": datetime.now(timezone.utc).isoformat()}
            log(db, "audit", "task_resolved", b.id, task_id=t.id, title=t.title)
            n += 1
    return n


def plan_from_audits(db: Session, b: Business, issues: list[dict[str, Any]], audited: list[str] | None = None) -> list[AgentTask]:
    """Planner: one task per actionable issue, highest impact first, capped per run. Tasks for issues that are gone are closed first."""
    if audited:
        reconcile(db, b, issues, audited)
    order = {"critical": 0, "serious": 1, "warning": 2, "info": 3}
    tasks: list[AgentTask] = []
    for i in sorted(issues, key=lambda x: order.get(x.get("level"), 9))[:10]:
        area = i.get("area", "")
        kind = "profile_edit" if area == "GBP" else "website_fix" if area in ("Technical", "On-page", "Structured data", "Crawlability", "Indexing", "Mobile", "Security", "Speed", "Images") else "outreach_email" if area in ("Backlinks", "Citations") else "profile_edit"
        t = _task(db, b, {"profile_edit": "gbp", "website_fix": "audit", "outreach_email": "outreach"}[kind], kind, i["title"], IMPACT.get(i.get("level"), "Medium"),
                  fix=i.get("fix", ""), area=area, code=i.get("code") or i.get("key"))
        if not (t.detail or {}).get("draft"):
            copilot.draft_for(db, b, t)  # the change itself, ready to approve
        tasks.append(t)
    db.commit()
    return tasks


MAX_REJECTED_DRAFTS = 3  # after this many turned-down drafts the person writes the reply


def draft_review_replies(db: Session, b: Business, language: str = "English") -> int:
    """Review agent: draft a reply for every unanswered review."""
    from .auto_publish import risk_flags
    from .preflight import Guard
    drafted, guard = 0, Guard(db, b)
    history: dict[int, list[AgentTask]] = {}
    for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "review_reply").order_by(AgentTask.id)):
        history.setdefault((t.detail or {}).get("review_id"), []).append(t)
    for r in db.scalars(select(Review).where(Review.business_id == b.id, Review.reply_status == "draft")):  # rejected before rejecting freed the review
        last = (history.get(r.id) or [None])[-1]
        if last is not None and last.status == "rejected" and (last.detail or {}).get("text") == r.reply_text:
            r.reply_text, r.reply_status = None, "none"
    for t in [t for ts in history.values() for t in ts if t.status == "pending" and "risk_flags" not in (t.detail or {})]:  # drafts made before reviews were flagged
        r = db.get(Review, (t.detail or {}).get("review_id"))
        if r is not None and (flags := risk_flags(r.body)):
            t.detail = {**(t.detail or {}), "risk_flags": flags}
    db.flush()
    from . import lessons
    learnt = lessons.for_prompt(db, b.id, "review_reply")
    for r in db.scalars(select(Review).where(Review.business_id == b.id, Review.reply_status == "none", Review.gone_at.is_(None))):
        if drafted >= 20:
            break
        if sum(1 for t in history.get(r.id, []) if t.status == "rejected" and not t.result) >= MAX_REJECTED_DRAFTS:  # a draft closed by the system carries a note
            continue
        text = ai.complete(
            f"You reply to Google reviews for the business owner.\n{ai.RULES}\n- Never offer anything in exchange for reviews.\n- For negative reviews: thank, acknowledge the issue, invite them to contact the business offline.",
            f"Business profile:\n{ai.profile_text(b)}\n\nReview ({r.rating} stars) by {r.author or 'a customer'}:\n\"{r.body or '(rating only)'}\"\n\nWrite the owner's reply in {language}, 40-90 words. Return only the reply.{learnt}",
            max_tokens=400) if ai.is_configured() else None
        if not text:
            continue
        if why := guard.foreign(text) or guard.private(text):  # never queued: the next run writes another
            log(db, "assistant", "draft_blocked", b.id, kind="review_reply", why=why)
            continue
        r.reply_text, r.reply_status, r.reply_language = text, "draft", language
        flags = risk_flags(r.body)
        _task(db, b, "review", "review_reply", f"Reply to {r.rating}★ review by {r.author or 'a customer'}", "High" if r.rating <= 3 or flags else "Medium", review_id=r.id, rating=r.rating, text=text,
              **({"risk_flags": flags} if flags else {}))
        drafted += 1
    db.commit()
    return drafted


def draft_weekly_post(db: Session, b: Business, topic: str = "") -> AgentTask | None:
    """GBP agent: draft this week's post."""
    if not ai.is_configured():
        return None
    from . import post_products
    products = post_products.offered(db, b)
    out = ai.complete_json(f"You write Google Business Profile posts.\n{ai.RULES}\n{post_products.HEADING}",
                           f"Business profile:\n{ai.profile_text(b)}\n\nWrite one Update post{' about: ' + topic if topic else ' about one main service'}, under 1200 characters.{post_products.lines(products)} Return JSON {{\"title\": \"\", \"body\": string, \"cta_type\": \"BOOK\"|\"LEARN_MORE\"|\"CALL\", \"product\": 0}}.")
    product = post_products.take(products, out.get("product"))
    post = Post(business_id=b.id, post_type="Update", title=out.get("title") or None, body=str(out.get("body", ""))[:1500], cta_type=out.get("cta_type"), cta_url=post_products.button(b, b.booking_url or b.website, product), status="draft", ai_generated=True)
    from . import preflight
    preflight.require(preflight.Guard(db, b).post(post))
    db.add(post)
    db.flush()
    task = _task(db, b, "gbp", "gbp_post", f"Weekly post: {post.body[:60]}…", "Medium", post_id=post.id, body=post.body, **({"product": product} if product else {}))
    from . import post_pictures
    if post_pictures.available():
        post_pictures.hold(task)
    db.commit()
    post_pictures.attach(db, b, [post], {post.id: task})
    return task


# What is sent to Google as a new item or a new text: each is sent by one worker at a time, once.
SENT_ONCE = {"gbp_post", "gbp_photo", "review_reply"}
SEND_LOCK_BASE = 731_100_000_000
_SENDING: set[int] = set()
_SENDING_GUARD = threading.Lock()


def _planned_later(task: AgentTask) -> bool:
    """A post or photo whose chosen time has not come yet."""
    from . import autopilot
    try:
        when = autopilot.parse_when((task.detail or {}).get("publish_at"))
    except autopilot.AutopilotError:
        return False
    return when is not None and when > datetime.now(timezone.utc) + timedelta(minutes=2)


def decide(db: Session, task: AgentTask, approve: bool, actor: str) -> AgentTask:
    if approve and task.kind in ALWAYS_ASK:
        from . import post_pictures, preflight
        preflight.require(post_pictures.not_ready(db, task))
        owner = db.get(Business, task.business_id)
        preflight.require(preflight.Guard(db, owner).task(task) if owner is not None else None)
    if approve and task.kind in ("gbp_post", "gbp_photo") and _planned_later(task):
        from . import autopilot
        b = db.get(Business, task.business_id)
        if b is not None and autopilot.linked(b):  # approving keeps the chosen time; "publish now" takes the time off first
            return autopilot.approve(db, b, task, actor)
    status = "approved" if approve else "rejected"
    db.flush()
    # One decision per item: of two requests arriving together, only the first changes it.
    claimed = db.execute(update(AgentTask).where(AgentTask.id == task.id, AgentTask.status.in_(("pending", "scheduled"))).values(status=status).execution_options(synchronize_session=False)).rowcount
    if not claimed:
        db.commit()
        db.refresh(task)
        return task
    task.status = status
    task.decided_by, task.decided_at = actor, datetime.now(timezone.utc)
    if approve:
        from . import approvals
        approvals.record(db, task, actor)
    log(db, actor, "task_approved" if approve else "task_rejected", task.business_id, task_id=task.id, title=task.title)
    if not approve and task.kind == "review_reply":
        r = db.get(Review, (task.detail or {}).get("review_id"))
        if r is not None and r.reply_status == "draft":  # the review is unanswered again, so another reply can be written
            r.reply_text, r.reply_status = None, "none"
    db.commit()
    if approve:
        apply(db, task, actor)
    return task


def _track_outcome(db: Session, task: AgentTask) -> None:
    """Take a baseline so the effect of this task can be measured after 14 and 30 days. Never lets tracking break the task."""
    try:
        from ..backlinks import outcomes
        outcomes.start(db, task.business_id, task.kind, f"task:{task.id}", task.title)
    except Exception as exc:  # pragma: no cover - defensive
        log_exc = logging.getLogger("seo.agent")
        log_exc.warning("Outcome tracking skipped for task %s: %s", task.id, exc)


def apply(db: Session, task: AgentTask, actor: str = "agent") -> AgentTask:
    """Carry out an approved task. Google writes need the business linked to a connected account.

    The scheduler's two jobs, "publish now" and a retry can all reach the same item: it is locked while it is sent, and read again inside the lock."""
    if task.kind not in SENT_ONCE:
        return _apply(db, task, actor)
    with _SENDING_GUARD:
        if task.id in _SENDING:
            return task
        _SENDING.add(task.id)
    try:
        with locks.AdvisoryLock(db.get_bind(), SEND_LOCK_BASE + task.id) as lock:  # other server processes
            if not lock.acquired:
                return task
            db.commit()  # what the caller changed is saved before the item is read again
            db.refresh(task)
            if task.status not in ("approved", "scheduled"):  # another worker has dealt with it
                return task
            return _apply(db, task, actor)
    finally:
        with _SENDING_GUARD:
            _SENDING.discard(task.id)


class ReplyExists(gbp.GbpError):
    pass


def _keep_newer_reply(client: Any, b: Business, rid: str, r: Review, task: AgentTask, text: str) -> str | None:
    """Returns the reply that is on Google now (it is replaced). Google holds one reply per review and sending replaces it: a reply this draft was not written to replace is kept."""
    live = next((x for x in client.reviews(b.gbp_account, b.gbp_location) if (x.get("reviewId") or (x.get("name") or "").rsplit("/", 1)[-1]) == rid), None)
    reply = (live or {}).get("reviewReply") or {}
    there = (reply.get("comment") or "").strip()
    if not there or there == (text or "").strip():
        return there or None
    written = gbp._google_time(reply.get("updateTime"))
    created = task.created_at if task.created_at is None or task.created_at.tzinfo else task.created_at.replace(tzinfo=timezone.utc)
    if r.replied_at is not None and written is not None and created is not None and written <= created:
        return there  # the app knew of that reply when this text was prepared: the person is changing it
    r.reply_text, r.reply_status, r.replied_at = there, "posted", written or datetime.now(timezone.utc)
    raise ReplyExists("This review already has a reply on Google, so yours was not sent. The reply that is there is now shown on the review; edit it if you want to change it.")


MAX_SEND_TRIES = 6


def _not_taken(exc: Exception) -> bool:
    """Google certainly did not take the item (too many requests, unavailable, never reached), so sending it again cannot post it twice.
    A server error or a time-out is not in this list: the item may already be on the profile."""
    return getattr(exc, "status", None) in (429, 503) or isinstance(exc, (httpx.ConnectError, httpx.ConnectTimeout))


def _close_other_failures(db: Session, task: AgentTask) -> None:
    """One item went out: earlier failed attempts at the same review or post are closed, so none of them can send it again."""
    key = {"review_reply": "review_id", "gbp_post": "post_id"}.get(task.kind)
    if not key:
        return
    for t in db.scalars(select(AgentTask).where(AgentTask.business_id == task.business_id, AgentTask.kind == task.kind, AgentTask.status == "failed", AgentTask.id != task.id)):
        if (t.detail or {}).get(key) == (task.detail or {}).get(key):
            t.status, t.result = "rejected", {"note": "A later attempt went through."}


def _sending(db: Session, task: AgentTask) -> None:
    """Saved just before the call to Google: if this server stops before the answer is saved, the item is looked up on Google (services/reconcile.py) instead of being sent again."""
    now = datetime.now(timezone.utc).isoformat()
    task.status, task.result = "unknown", {"since": now, "looked_at": now, "looks": 0, "note": "Being sent to Google."}
    db.commit()


def _by_hand(db: Session, task: AgentTask, actor: str, result: dict[str, Any]) -> AgentTask:
    """Nothing was sent: the task says a person has to do it, and is not counted as done."""
    task.status, task.result = "handoff", result
    log(db, actor, "task_handed_off", task.business_id, task_id=task.id, kind=task.kind)
    db.commit()
    return task


def _apply(db: Session, task: AgentTask, actor: str) -> AgentTask:
    b = db.get(Business, task.business_id)
    from . import approvals
    if why := approvals.problem(db, task, actor.startswith("scheduled:")):
        approvals.send_back(db, task, why)
        log(db, actor, "task_needs_approval_again", task.business_id, task_id=task.id, why=why)
        from ..models import Notification
        db.add(Notification(business_id=b.id, owner_id=b.owner_id, kind="publish_failed", title=f"Approve again: {task.title[:120]}", body=why, link="/gmb-automation"))
        db.commit()
        return task
    from . import change_log, failures, preflight
    if why := preflight.Guard(db, b).task(task):  # checked again at the last moment: a website or number may have changed since it was approved
        approvals.send_back(db, task, why)
        log(db, actor, "task_blocked", task.business_id, task_id=task.id, kind=task.kind, why=why, code="WRONG_BUSINESS")
        failures.tell(db, b, f"Not sent, please check: {task.title[:120]}", why, "/gmb-automation", "WRONG_BUSINESS")
        db.commit()
        return task
    changes: dict[str, Any] = {}
    from . import reconcile
    if reconcile.open_for(db, task):
        approvals.send_back(db, task, "An earlier attempt is still being checked on Google, so this was not sent.")
        db.commit()
        return task
    edits: dict[str, Any] = {}
    if task.kind == "profile_edit" and isinstance((task.detail or {}).get("changes"), dict):
        from . import autopilot
        edits, why = autopilot.current_changes(b, task.detail)
        if why:
            approvals.send_back(db, task, why)
            task.detail = {**task.detail, "changes": edits, "before": autopilot.profile_state(b)}  # shown against what the profile says now
            log(db, actor, "task_needs_approval_again", task.business_id, task_id=task.id, why=why)
            db.commit()
            return task
    try:
        if task.kind == "review_reply":
            r = db.get(Review, task.detail.get("review_id"))
            if b.connection and b.gbp_account and r and r.external_id:
                client = gbp.GbpClient(b.connection)
                rid = r.external_id
                if rid.startswith("places/"):  # saved from the public Maps listing: Google takes a reply only under the Business Profile's own id for the review
                    rid = gbp.business_review_id(client, b.gbp_account, b.gbp_location, r)
                    if not rid:
                        raise gbp.GbpError(gbp.ONLY_PUBLIC_REVIEW)
                    r.external_id = rid
                old = _keep_newer_reply(client, b, rid, r, task, task.detail.get("text") or r.reply_text)
                changes = {"reply": {"before": old, "after": task.detail.get("text") or r.reply_text}}
                _sending(db, task)
                client.reply_review(b.gbp_account, b.gbp_location, rid, task.detail.get("text") or r.reply_text)
                r.reply_status, r.replied_at = "posted", datetime.now(timezone.utc)
                task.result = {"posted": True, "confirmed": gbp.reply_confirmed(client, b.gbp_account, b.gbp_location, rid)}
            else:
                return _by_hand(db, task, actor, {"posted": False, "note": "Not linked to Google: the reply is saved, post it yourself on Google."})
        elif task.kind == "gbp_post":
            p = db.get(Post, task.detail.get("post_id"))
            if p and b.connection and b.gbp_account:
                from . import post_clicks, post_image_host as ph
                chosen = p.image_url
                try:  # a Google post always carries a picture, at an address Google can fetch itself (see post_image_host)
                    picture = ph.source_url(db, b, p)
                except ph.HostError as exc:
                    raise gbp.GbpError(str(exc)) from exc
                if chosen and p.image_url != chosen:  # the approved picture, now at an address Google gave it: still the one that was approved
                    task.detail = {**task.detail, "hosted": {"from": chosen, "to": p.image_url}}
                if not p.image_url:
                    p.image_url = picture  # the picture drawn from the post's words is shown in the posts table too
                _sending(db, task)
                created = gbp.GbpClient(b.connection).create_post(b.gbp_account, b.gbp_location, {"post_type": p.post_type, "title": p.title, "body": p.body, "cta_type": p.cta_type, "cta_url": post_clicks.tag_url(p.cta_url, p.id), "image_url": picture,
                                                                                                    "starts_on": p.starts_on, "ends_on": p.ends_on, "start_time": p.start_time, "end_time": p.end_time, "coupon_code": p.coupon_code, "redeem_url": p.redeem_url, "terms": p.terms}, require_photo=True)
                if created.get("state") == "REJECTED":
                    raise gbp.GbpError("Google rejected this post, so customers cannot see it. Change the text, the button link or the photo, then publish it again.")
                p.status, p.external_id, p.published_at = "published", created.get("name"), datetime.now(timezone.utc)
                task.status, task.applied_at, task.result = "applied", datetime.now(timezone.utc), {"published": True, "state": created.get("state")}
                db.commit()  # Google has it: saved before anything else is done, so it can never be sent twice
                changes = {"post": {"before": None, "after": p.body}}
                photos_note = None
                if not ph._is_profile_photo(picture):  # a post's picture is shown on the post only: add it to the profile's Photos too, so it appears under Photos on Google
                    try:
                        gbp.GbpClient(b.connection).add_media(b.gbp_account, b.gbp_location, "ADDITIONAL", data=ph.picture_bytes(b, p))
                    except Exception as exc:  # noqa: BLE001 - the post is already live: a failed extra upload is reported, not fatal
                        photos_note = f"The post is live, but its picture could not be added to the profile's Photos: {str(exc)[:200]}"
                task.result = {"published": True, "state": created.get("state")} | ({"note": photos_note} if photos_note else {}) | ({"note": "Published without " + " and ".join(created["dropped"]) + ": Google refused " + ("it" if len(created["dropped"]) == 1 else "them") + ". Add a photo uploaded to the profile (Photos) or a link to a real page and publish again."} if created.get("dropped") else {})
            else:
                return _by_hand(db, task, actor, {"published": False, "note": "Not linked to Google."})
        elif task.kind == "keyword_add" and (task.detail or {}).get("source") == "autopilot":
            from . import autopilot
            task.result = autopilot.apply_keyword(db, b, task)
        elif task.kind == "gbp_photo":
            from . import autopilot
            task.result = autopilot.apply_photo(db, b, task)
        elif task.kind == "profile_edit" and (task.detail or {}).get("changes"):
            from . import autopilot
            changes = change_log.diff(b, edits)
            task.result = {"pushed_to_google": autopilot.apply_profile(db, b, edits)}
        else:
            # Profile edits, website fixes and outreach need a person (the platform cannot edit a client's website): the task
            # says so instead of claiming it was applied, and the next audit closes it when the issue is really gone.
            task.result = {"handoff": True, "note": "Needs a person to make this change. It closes by itself when the next audit no longer reports it."}
            task.status = "handoff"
            log(db, actor, "task_handed_off", task.business_id, task_id=task.id, kind=task.kind)
            _track_outcome(db, task)
            db.commit()
            return task
        task.status, task.applied_at = "applied", datetime.now(timezone.utc)
        _close_other_failures(db, task)
        log(db, actor, "task_applied", task.business_id, task_id=task.id, kind=task.kind, result=task.result, **change_log.detail(changes))
        _track_outcome(db, task)
        if task.kind == "gbp_post":
            _tell_post(db, b, task, True)
    except Exception as exc:
        tries = int((task.detail or {}).get("tries") or 0)
        # A post or photo the scheduler sends is tried again by itself; a picture Google could not fetch counts as passing too.
        again = actor.startswith("scheduled:") and task.kind in ("gbp_post", "gbp_photo") and tries < MAX_SEND_TRIES and (_not_taken(exc) or isinstance(exc, gbp.SignInLost) or (task.kind == "gbp_post" and "picture" in str(exc).lower()))
        if task.kind in reconcile.KINDS and reconcile.lost(exc):  # Google may have taken it: never resent before it is checked
            reconcile.hold(task, exc)
            from ..models import Notification
            db.add(Notification(business_id=b.id, owner_id=b.owner_id, kind="publish_failed", title=f"Google did not answer: {task.title[:110]}",
                                body="It is being checked on Google and is not sent again meanwhile.", link="/gmb-automation"))
            log(db, actor, "task_outcome_unknown", task.business_id, task_id=task.id, kind=task.kind, error=str(exc)[:200], code=failures.code(exc))
            db.commit()
            return task
        task.status = "failed"
        task.result = {"error": str(exc)[:500], "code": failures.code(exc), "at": datetime.now(timezone.utc).isoformat()} | ({"retry": True} if again else {})
        log(db, actor, "task_failed", task.business_id, task_id=task.id, kind=task.kind, error=str(exc)[:200], code=failures.code(exc), **({"again": True} if again else {}))
        if task.kind == "review_reply":  # the record a retry needs: who approved it
            task.detail = {**(task.detail or {}), "approved_by": task.decided_by or actor}
        if not again:
            if task.kind == "gbp_post":
                _tell_post(db, b, task, False)
            else:
                _tell_failed(db, b, task)
    db.commit()
    return task


def _tell_failed(db: Session, b: Business | None, task: AgentTask) -> None:
    """A reply, photo or profile change could not be sent: the owner is told in the bell and by email."""
    what = {"review_reply": "review reply", "gbp_photo": "photo", "profile_edit": "profile change"}.get(task.kind)
    if b is None or what is None:
        return
    from . import failures
    failures.tell(db, b, f"A {what} could not be sent: {b.name}", str((task.result or {}).get("error") or "unknown error")[:300], "/gmb-profile/tasks", (task.result or {}).get("code") or "")


def _tell_post(db: Session, b: Business | None, task: AgentTask, ok: bool) -> None:
    """A Google post went out (or could not): its status follows, and the owner is told in the bell. A post that was not linked stays as it was."""
    try:
        p = db.get(Post, (task.detail or {}).get("post_id"))
        if b is None or p is None:
            return
        published = ok and p.status == "published"
        if not ok:
            p.status = "failed"
        elif not published:
            return
        from ..models import Notification
        what = (p.title or p.body or "Post")[:70]
        if published and (task.result or {}).get("state") not in (None, "LIVE"):  # Google checks a new post before it shows it
            title, body = f"Your post was sent to Google: {what}", "Google is checking it before it shows. You are told if Google rejects it."
        elif published:
            title, body = f"Your Google post is live: {what}", "It was published on your Google Business Profile at the time you set."
        else:
            title, body = f"Your Google post could not be published: {what}", f"It was not published ({(task.result or {}).get('error', 'unknown error')[:200]}). Open Google posts to try again."
        if not ok:
            from . import failures
            n = failures.tell(db, b, title, body, "/google-posts", (task.result or {}).get("code") or "")
            if n is not None:
                n.kind = "post_failed"
            return
        db.add(Notification(business_id=b.id, owner_id=b.owner_id, kind="post_published" if published else "post_failed", title=title, body=body, link="/google-posts"))
    except Exception:  # noqa: BLE001 - telling the owner must never undo the post
        logging.getLogger("seo.agent").warning("Post notification skipped for task %s", task.id)


def auto_apply_pending(db: Session) -> int:
    """Autopilot: apply pending tasks whose kind doesn't need approval."""
    n = 0
    for t in db.scalars(select(AgentTask).where(AgentTask.status == "pending", AgentTask.requires_approval.is_(False))):
        t.status = "approved"
        t.decided_by = "autopilot"
        apply(db, t, "autopilot")
        n += 1
    return n
