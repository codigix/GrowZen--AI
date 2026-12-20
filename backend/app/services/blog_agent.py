"""Blog agent: takes the next topic of the AI content plan, writes the article with the same pipeline as Blog Studio,
checks it, and publishes it through the project's connected destination (React.js blog API, WordPress, Ghost ...).

One article at a time, at most one per run (weekly):
  ask   -> the article is written and kept as a finished draft in Blog Studio; a person publishes it
  auto  -> the article is published when it passes the checks (enough words, no more than 2 warnings); otherwise it waits with the reason
Articles are written in the background (they take minutes); the next run publishes what finished.
"""
from __future__ import annotations

import logging
import threading
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Article, Business

logger = logging.getLogger("seo.blog_agent")
MIN_WORDS = 500
MAX_WARNINGS = 2


def _words(a: Article) -> int:
    import re
    return len(re.sub(r"<[^>]+>", " ", a.body or "").split())


def _mine(db: Session, b: Business) -> list[Article]:
    return [a for a in db.scalars(select(Article).where(Article.business_id == b.id).order_by(Article.id.desc()).limit(40)) if (a.stats or {}).get("autopilot")]


def _published(a: Article) -> bool:
    return (a.react_status == "publish") or (a.wp_status in ("publish", "published")) or bool(a.react_url and a.react_status != "deleted")


def _write_in_background(article_id: int) -> None:
    from ..db import SessionLocal
    from . import articles as svc
    try:
        with SessionLocal() as db:
            svc.run_batch(db, [article_id])
    except Exception:  # noqa: BLE001
        logger.exception("blog agent: writing article %s failed", article_id)


def make_image(b: Business, a: Article) -> tuple[bytes, dict, str]:
    """A featured photo for the article from its own topic and the business's services (AI picture, no text on it), as WebP, plus the alt text."""
    from . import featured_images as fi, nvidia_image as ni
    if not ni.available():
        raise RuntimeError("No AI picture service is configured (NVIDIA_API_KEY).")
    import re
    text = re.sub(r"<[^>]+>", " ", a.body or "")[:900]
    plan = ni.plan_for(b, a.title or a.topic, text, "Update")
    try:
        raw = ni.draw(plan["scene"])
    except ni.NvidiaImageError:  # the picture model refused the scene (it often does for people): a plain still-life of the business instead
        place = ", ".join(x for x in (getattr(b, "area", None), getattr(b, "city", None)) if x)
        raw = ni.draw(ni.prompt_for(b.primary_category, (a.keyword or a.topic or "")[:120], place or None) + " A still-life of the products or the place only. No people, no faces, no hands.")
    webp, info = fi.convert(raw, None, 1)
    alt = " ".join(f"{a.keyword} - {a.title or a.topic or ''}".split())[:255]
    return webp, info, alt


def add_image(db: Session, b: Business, a: Article) -> str | None:
    """Attach the generated picture; returns why not when it could not be made (the article then simply has no featured image)."""
    from . import featured_images as fi
    if fi.path_of(a.featured_image_path):
        return None
    try:
        webp, info, alt = make_image(b, a)
    except Exception as exc:  # noqa: BLE001
        return str(exc)[:140]
    a.featured_image_path = fi.save(b.id, a.id, webp, "webp", old_rel=a.featured_image_path)
    a.featured_image_info, a.featured_image_alt, a.wp_media_id, a.featured_image_url = info, alt, None, None
    db.commit()
    return None


def _publish(db: Session, b: Business, a: Article) -> str:
    from . import article_publishing as ap
    c = ap.react_target(db, b)
    if c:
        out = ap.publish_react(db, a, c, "publish", None)
        return out.get("url") or a.react_url or "the website"
    t = ap.site_target(db, b)
    if t:
        out = ap.publish_site(db, b, a, t, "publish", None)
        return out.get("url") or a.wp_url or "the website"
    raise RuntimeError("No publishing destination is connected (Blog Studio, Publish & Schedule).")


def run(db: Session, b: Business, mode: str, wait: bool = False) -> dict[str, Any]:
    from . import ai
    mine = _mine(db, b)
    notes: list[str] = []
    done = 0
    # 1. what finished since the last run
    for a in mine:
        if a.status == "completed" and not _published(a):
            miss = add_image(db, b, a)
            if miss:
                notes.append(f"No featured image for “{a.title or a.keyword}”: {miss}")
            w, warn = _words(a), len(a.warnings or [])
            if mode != "auto":
                notes.append(f"“{a.title or a.keyword}” is written ({w} words) and waits in Blog Studio for you to publish.")
            elif w < MIN_WORDS or warn > MAX_WARNINGS:
                notes.append(f"“{a.title or a.keyword}” was not published: {w} words and {warn} warnings (it needs {MIN_WORDS}+ words and at most {MAX_WARNINGS} warnings). Open it in Blog Studio.")
            else:
                try:
                    url = _publish(db, b, a)
                    a.stats = {**(a.stats or {}), "autopilot_published_at": datetime.now(timezone.utc).isoformat()}
                    db.commit()
                    done += 1
                    notes.append(f"Published “{a.title or a.keyword}”: {url}")
                except Exception as exc:  # noqa: BLE001
                    db.rollback()
                    notes.append(f"Could not publish “{a.title or a.keyword}”: {str(exc)[:140]}")
    # a failed article (an AI provider was down) is tried again, twice at most, before it is given up
    for a in mine:
        n = int((a.stats or {}).get("autopilot_tries", 1))
        if a.status == "failed" and n < 3:
            a.status, a.error, a.stats = "pending", None, {**(a.stats or {}), "autopilot_tries": n + 1}
            db.commit()
            threading.Thread(target=_write_in_background, args=(a.id,), daemon=True).start()
            return {"done": done, "note": " ".join(notes + [f"Trying “{a.topic}” again (attempt {n + 1} of 3): the AI service did not answer last time."])}
        if a.status == "failed":
            notes.append(f"“{a.topic}” failed three times: {(a.error or '')[:120]}")
    # 2. start the next one, only when nothing is open
    open_ = [a for a in _mine(db, b) if a.status in ("pending", "generating") or (a.status == "completed" and not _published(a))]
    if open_:
        notes.append("Not starting another article until the open one is dealt with.")
        return {"done": done, "note": " ".join(notes)} if (done or notes) else {"skipped": "An article is already open."}
    if not ai.is_configured():
        return {"done": done, "note": " ".join(notes) or "AI is not set up."} if done else {"skipped": "AI is not set up."}
    plan = ((b.seo_autopilot or {}).get("content_plan") or {}).get("topics") or []
    used = {" ".join((a.topic or "").lower().split()) for a in db.scalars(select(Article).where(Article.business_id == b.id))}
    nxt = next((t for t in plan if " ".join(t["title"].lower().split()) not in used), None)
    if nxt is None:
        return {"done": done, "note": " ".join(notes) or "Every topic of the content plan already has an article."} if (done or notes) else {"skipped": "No unused topic in the content plan yet."}
    a = Article(business_id=b.id, topic=nxt["title"][:255], keyword=nxt["keyword"][:255], length="standard", status="pending", secondary_keywords=[],
                stats={"autopilot": True, "autopilot_why": nxt.get("why"), "intent": nxt.get("intent")})
    db.add(a)
    db.commit()
    if wait:
        _write_in_background(a.id)
        db.refresh(a)
        notes.append(f"Wrote “{a.title or nxt['title']}” ({a.status}).")
    else:
        threading.Thread(target=_write_in_background, args=(a.id,), daemon=True).start()
        notes.append(f"Started writing “{nxt['title']}” for the keyword “{nxt['keyword']}”: it takes a few minutes, and the next run " + ("publishes it." if mode == "auto" else "leaves it ready in Blog Studio."))
    return {"done": done + 1, "note": " ".join(notes)}
