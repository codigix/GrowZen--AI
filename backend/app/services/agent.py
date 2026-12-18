import logging
"""The AI agent: a planner turns audit results into tasks; workers draft the changes; a person
approves (or the playbook's autopilot rules do); approved tasks are applied through the APIs.

Nothing reaches Google or the website from here without passing `needs_approval` first.
"""
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import AgentTask, Business, Post, Review
from . import ai, copilot, gbp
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
    existing = db.scalar(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == kind, AgentTask.title == title, AgentTask.status == "pending"))
    if existing:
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


def draft_review_replies(db: Session, b: Business, language: str = "English") -> int:
    """Review agent: draft a reply for every unanswered review."""
    drafted = 0
    for r in db.scalars(select(Review).where(Review.business_id == b.id, Review.reply_status == "none").limit(20)):
        text = ai.complete(
            f"You reply to Google reviews for the business owner.\n{ai.RULES}\n- Never offer anything in exchange for reviews.\n- For negative reviews: thank, acknowledge the issue, invite them to contact the business offline.",
            f"Business profile:\n{ai.profile_text(b)}\n\nReview ({r.rating} stars) by {r.author or 'a customer'}:\n\"{r.body or '(rating only)'}\"\n\nWrite the owner's reply in {language}, 40-90 words. Return only the reply.",
            max_tokens=400) if ai.is_configured() else None
        if not text:
            continue
        r.reply_text, r.reply_status, r.reply_language = text, "draft", language
        _task(db, b, "review", "review_reply", f"Reply to {r.rating}★ review by {r.author or 'a customer'}", "High" if r.rating <= 3 else "Medium", review_id=r.id, rating=r.rating, text=text)
        drafted += 1
    db.commit()
    return drafted


def draft_weekly_post(db: Session, b: Business, topic: str = "") -> AgentTask | None:
    """GBP agent: draft this week's post."""
    if not ai.is_configured():
        return None
    out = ai.complete_json(f"You write Google Business Profile posts.\n{ai.RULES}",
                           f"Business profile:\n{ai.profile_text(b)}\n\nWrite one Update post{' about: ' + topic if topic else ' about one main service'}, under 1200 characters. Return JSON {{\"title\": \"\", \"body\": string, \"cta_type\": \"BOOK\"|\"LEARN_MORE\"|\"CALL\"}}.")
    post = Post(business_id=b.id, post_type="Update", title=out.get("title") or None, body=str(out.get("body", ""))[:1500], cta_type=out.get("cta_type"), cta_url=b.booking_url or b.website, status="draft", ai_generated=True)
    from . import post_image_host
    post.image_url = post_image_host.pick_profile_photo(db, b)
    db.add(post)
    db.flush()
    task = _task(db, b, "gbp", "gbp_post", f"Weekly post: {post.body[:60]}…", "Medium", post_id=post.id, body=post.body)
    db.commit()
    return task


def decide(db: Session, task: AgentTask, approve: bool, actor: str) -> AgentTask:
    task.status = "approved" if approve else "rejected"
    task.decided_by, task.decided_at = actor, datetime.now(timezone.utc)
    log(db, actor, "task_approved" if approve else "task_rejected", task.business_id, task_id=task.id, title=task.title)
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
    """Carry out an approved task. Google writes need the business linked to a connected account."""
    b = db.get(Business, task.business_id)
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
                client.reply_review(b.gbp_account, b.gbp_location, rid, task.detail.get("text") or r.reply_text)
                r.reply_status, r.replied_at = "posted", datetime.now(timezone.utc)
                task.result = {"posted": True, "confirmed": gbp.reply_confirmed(client, b.gbp_account, b.gbp_location, rid)}
            else:
                task.result = {"posted": False, "note": "Not linked to Google: reply saved, post it manually."}
        elif task.kind == "gbp_post":
            p = db.get(Post, task.detail.get("post_id"))
            if p and b.connection and b.gbp_account:
                from . import post_clicks, post_image_host as ph
                try:  # a Google post always carries a picture, at an address Google can fetch itself (see post_image_host)
                    picture = ph.source_url(db, b, p)
                except ph.HostError as exc:
                    raise gbp.GbpError(str(exc)) from exc
                if not p.image_url:
                    p.image_url = picture  # the picture drawn from the post's words is shown in the posts table too
                created = gbp.GbpClient(b.connection).create_post(b.gbp_account, b.gbp_location, {"post_type": p.post_type, "title": p.title, "body": p.body, "cta_type": p.cta_type, "cta_url": post_clicks.tag_url(p.cta_url, p.id), "image_url": picture,
                                                                                                    "starts_on": p.starts_on, "ends_on": p.ends_on, "start_time": p.start_time, "end_time": p.end_time, "coupon_code": p.coupon_code, "redeem_url": p.redeem_url, "terms": p.terms}, require_photo=True)
                p.status, p.external_id, p.published_at = "published", created.get("name"), datetime.now(timezone.utc)
                photos_note = None
                if not ph._is_profile_photo(picture):  # a post's picture is shown on the post only: add it to the profile's Photos too, so it appears under Photos on Google
                    try:
                        gbp.GbpClient(b.connection).add_media(b.gbp_account, b.gbp_location, "ADDITIONAL", data=ph.picture_bytes(b, p))
                    except Exception as exc:  # noqa: BLE001 - the post is already live: a failed extra upload is reported, not fatal
                        photos_note = f"The post is live, but its picture could not be added to the profile's Photos: {str(exc)[:200]}"
                task.result = {"published": True} | ({"note": photos_note} if photos_note else {}) | ({"note": "Published without " + " and ".join(created["dropped"]) + ": Google refused " + ("it" if len(created["dropped"]) == 1 else "them") + ". Add a photo uploaded to the profile (Photos) or a link to a real page and publish again."} if created.get("dropped") else {})
            else:
                task.result = {"published": False, "note": "Not linked to Google."}
        elif task.kind == "keyword_add" and (task.detail or {}).get("source") == "autopilot":
            from . import autopilot
            task.result = autopilot.apply_keyword(db, b, task)
        elif task.kind == "gbp_photo":
            from . import autopilot
            task.result = autopilot.apply_photo(db, b, task)
        elif task.kind == "profile_edit" and (task.detail or {}).get("changes"):
            from . import autopilot
            task.result = {"pushed_to_google": autopilot.apply_profile(db, b, task.detail["changes"])}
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
        log(db, actor, "task_applied", task.business_id, task_id=task.id, kind=task.kind, result=task.result)
        _track_outcome(db, task)
        if task.kind == "gbp_post":
            _tell_post(db, b, task, True)
    except Exception as exc:
        task.status, task.result = "failed", {"error": str(exc)[:500]}
        log(db, actor, "task_failed", task.business_id, task_id=task.id, error=str(exc)[:200])
        if task.kind == "gbp_post":
            _tell_post(db, b, task, False)
    db.commit()
    return task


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
        if published:
            title, body = f"Your Google post is live: {what}", "It was published on your Google Business Profile at the time you set."
        else:
            title, body = f"Your Google post could not be published: {what}", f"Google did not accept it ({(task.result or {}).get('error', 'unknown error')[:200]}). Open Google posts to try again."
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
