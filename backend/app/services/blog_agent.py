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
from datetime import datetime, timedelta, timezone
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


def _mine(db: Session, b: Business, light: bool = False) -> list[Article]:
    """The autopilot's own articles. `light` leaves out the article text (about 30 KB each): enough for the calendar and the pace, which never read it."""
    from sqlalchemy.orm import defer
    q = select(Article).where(Article.business_id == b.id).order_by(Article.id.desc()).limit(40)
    if light:
        q = q.options(defer(Article.body))
    return [a for a in db.scalars(q) if (a.stats or {}).get("autopilot")]


# How many posts a site should publish, by its stage (the table the owner gave). per_week is the pace the agent keeps: the middle of the range, rounded up.
STAGES = {
    "new": {"label": "New website", "per_week": 3, "week": "3", "month": "12"},
    "growing": {"label": "Growing website", "per_week": 3, "week": "2\u20133", "month": "8\u201312"},
    "established": {"label": "Established website", "per_week": 2, "week": "1\u20132", "month": "4\u20138"},
    "competitive": {"label": "Highly competitive industry", "per_week": 4, "week": "3\u20135", "month": "12\u201320"},
}


def stage(db: Session, b: Business) -> dict[str, Any]:
    """The website's stage: set by a person (Daily plan), or worked out from its own measured figures (referring domains, pages in Google, keywords in the top 10)."""
    chosen = (b.seo_autopilot or {}).get("blog_stage")
    if chosen in STAGES:
        return {"key": chosen, **STAGES[chosen], "auto": False, "why": "Set by you."}
    snaps = (b.seo_autopilot or {}).get("snapshots") or []
    v = (snaps[0].get("v") if snaps and isinstance(snaps[0], dict) else None) or {}
    rd, idx, top = int(v.get("referring_domains") or 0), int(v.get("indexed_pages") or 0), int(v.get("top10") or 0)
    if rd >= 50 or idx >= 60 or top >= 10:
        key = "established"
    elif rd >= 10 or idx >= 15 or top >= 1:
        key = "growing"
    else:
        key = "new"
    return {"key": key, **STAGES[key], "auto": True, "why": f"Worked out from {rd} referring domain{'s' if rd != 1 else ''}, {idx} page{'s' if idx != 1 else ''} in Google and {top} keyword{'s' if top != 1 else ''} in the top 10 (new: under 10 / 15 / 1; established: 50 / 60 / 10 or more)."}


def pace(db: Session, b: Business, mine: list[Article] | None = None) -> dict[str, Any]:
    """Where the project stands against its weekly pace: posts started in the last 7 days, and the earliest time the next one may start (spread evenly, not in a burst)."""
    st = stage(db, b)
    now = datetime.now(timezone.utc)
    mine = mine if mine is not None else _mine(db, b, light=True)
    at = lambda a: (a.created_at if a.created_at and a.created_at.tzinfo else (a.created_at or now).replace(tzinfo=timezone.utc))  # noqa: E731
    recent = sorted(at(a) for a in mine if at(a) >= now - timedelta(days=7))
    gap = timedelta(days=max(1, 7 // st["per_week"]))
    next_at = now
    if len(recent) >= st["per_week"]:
        next_at = max(next_at, recent[len(recent) - st["per_week"]] + timedelta(days=7))
    if recent:
        next_at = max(next_at, recent[-1] + gap)
    return {**st, "started_7d": len(recent), "next_at": next_at.isoformat() if next_at > now else None, "starts": [r.isoformat() for r in recent]}


# Posting days by weekly pace (Monday = 0): spread across the week, never two days in a row more than the pace needs
POST_DAYS = {1: [2], 2: [1, 4], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 3, 4]}


def _norm(t: str | None) -> str:
    return " ".join((t or "").lower().split())


def _topics_left(db: Session, b: Business) -> list[dict[str, Any]]:
    """Topics of the content plan that have no article on the website (a topic whose post was deleted can be written again, in the current format)."""
    plan = ((b.seo_autopilot or {}).get("content_plan") or {}).get("topics") or []
    live = {_norm(t) for t, st in db.execute(select(Article.topic, Article.react_status).where(Article.business_id == b.id)) if st != "deleted"}  # two columns only: not every article with its body
    return [t for t in plan if _norm(t.get("title")) not in live]


def schedule(db: Session, b: Business, weeks: int = 4, mine: list[Article] | None = None) -> list[dict[str, Any]]:
    """The posting calendar: the dates on which a post goes live (set by the site's stage), what each one is about, and where it stands. A post is written the day before its
    date and published on it. Dates that already have a post show it; the others take the next topics of the content plan in order."""
    st = stage(db, b)
    days = POST_DAYS.get(st["per_week"], POST_DAYS[3])
    today = datetime.now(timezone.utc).date()
    live = [a for a in (mine if mine is not None else _mine(db, b, light=True)) if a.react_status != "deleted"]
    by_date: dict[str, Article] = {}
    for a in live:
        d = (a.stats or {}).get("post_on")
        if d:
            by_date[d] = a
    left = _topics_left(db, b)
    taken = {_norm(a.topic) for a in by_date.values()}
    left = [t for t in left if _norm(t.get("title")) not in taken]
    out: list[dict[str, Any]] = []
    for i in range(weeks * 7):
        d = today + timedelta(days=i)
        if d.weekday() not in days:
            continue
        key = d.isoformat()
        a = by_date.get(key)
        if a is not None:
            state = "published" if _published(a) else "ready" if a.status == "completed" else "failed" if a.status == "failed" else "writing"
            out.append({"date": key, "weekday": d.strftime("%a"), "state": state, "topic": a.title or a.topic, "keyword": a.keyword, "article_id": a.id})
        else:
            t = left.pop(0) if left else None
            out.append({"date": key, "weekday": d.strftime("%a"), "state": "planned" if t else "no_topic", "topic": t["title"] if t else None, "keyword": t.get("keyword") if t else None, "article_id": None})
    return out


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


def _draw_free(scene: str) -> bytes:
    """AI picture from Pollinations (no key; the free tier allows one picture per 45 seconds, plenty for one blog a day). Its small
    credit strip along the bottom edge is cropped off. Only the generic scene sentence is sent, never business data."""
    import io
    import time
    import httpx
    from PIL import Image
    from urllib.parse import quote
    prompt = f"{scene.strip()[:300]} Realistic product photograph, natural light. No people, no faces, no hands, no text, no letters, no logos, no watermark."
    last = ""
    for _ in range(4):
        try:
            r = httpx.get("https://image.pollinations.ai/prompt/" + quote(prompt), params={"width": 1280, "height": 720, "nologo": "true", "model": "flux"}, timeout=120, follow_redirects=True)
        except httpx.HTTPError as exc:
            last = exc.__class__.__name__
            time.sleep(10)
            continue
        if r.status_code == 200 and r.headers.get("content-type", "").startswith("image/"):
            im = Image.open(io.BytesIO(r.content)).convert("RGB")
            im = im.crop((0, 0, im.width, int(im.height * 0.92)))
            out = io.BytesIO()
            im.save(out, "JPEG", quality=90)
            return out.getvalue()
        last = f"HTTP {r.status_code}"
        time.sleep(50 if r.status_code in (402, 429, 503) else 10)
    raise RuntimeError(f"The picture service did not answer ({last}).")


def make_image(b: Business, a: Article) -> tuple[bytes, dict, str]:
    """A featured photo for the article from its own topic and the business's services (AI picture, no text on it), as WebP, plus the alt text."""
    from . import featured_images as fi, nvidia_image as ni
    import re
    text = re.sub(r"<[^>]+>", " ", a.body or "")[:900]
    plan = ni.plan_for(b, a.title or a.topic, text, "Update")
    raw = None
    from . import cloudflare_image as cf, openai_image as oi
    if oi.available():  # first choice, with the prompt made for a blog header (16:9, subject centred)
        try:
            raw = oi.draw(cf.blog_prompt(plan["scene"]), "blog")
        except oi.OpenAIImageError:
            raw = None
    if raw is None and cf.available():  # then Cloudflare FLUX
        try:
            raw = cf.draw(cf.blog_prompt(plan["scene"]))
        except cf.CloudflareImageError:
            raw = None
    if raw is None and ni.available():
        try:
            raw = ni.draw(plan["scene"])
        except ni.NvidiaImageError:  # the picture model refused the scene: a plain still-life of the business instead
            place = ", ".join(x for x in (getattr(b, "area", None), getattr(b, "city", None)) if x)
            try:
                raw = ni.draw(ni.prompt_for(b.primary_category, (a.keyword or a.topic or "")[:120], place or None) + " A still-life of the products or the place only. No people, no faces, no hands.")
            except ni.NvidiaImageError:
                raw = None
    if raw is None:
        raw = _draw_free(plan["scene"])
    try:  # the cover carries the article's own title, so readers see at once which topic the picture belongs to
        raw = cf.with_title(raw, a.title or a.topic or a.keyword or "", getattr(b, "name", "") or "")
    except Exception:  # noqa: BLE001 - the plain photo is used
        pass
    webp, info = fi.convert(raw, None, 1, max_side=1920)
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


def _rebuild_site(db: Session, b: Business, notes: list[str]) -> None:
    """A site that pre-renders its pages only shows a new post to Google as real HTML after its next build: leave a small commit so the host builds again. Best effort: the post is already live."""
    try:
        from . import fix_agent
        dep = fix_agent._site(db, b)
        paths = dep.list_paths()
        pre = next((p for p in paths if p.endswith("scripts/prerender.mjs")), None)
        if not pre:
            return
        stamp = pre.rsplit("/", 1)[0] + "/.rebuild"
        dep.write({stamp: datetime.now(timezone.utc).isoformat().encode()}, "SEO: rebuild so the new blog post is pre-rendered")
        notes.append("Asked the site to build again so the new post is pre-rendered for search engines.")
    except Exception as exc:  # noqa: BLE001
        notes.append(f"The site could not be asked to rebuild ({str(exc)[:90]}): the post is live, but search engines see it as HTML only after the next deploy.")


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


def _stuck(a: Any) -> bool:
    """A finished article that has waited unpublished for more than 2 days."""
    t = getattr(a, "updated_at", None) or getattr(a, "created_at", None)
    return bool(t) and datetime.now(timezone.utc) - t > timedelta(days=2)


def run(db: Session, b: Business, mode: str, wait: bool = False) -> dict[str, Any]:
    from . import ai
    mine = _mine(db, b)
    notes: list[str] = []
    done = 0
    # 1. what finished since the last run
    for a in mine:
        if a.status == "completed" and not _published(a):
            miss = add_image(db, b, a)  # decision: a blog is published only with its featured image
            w, warn = _words(a), len(a.warnings or [])
            if miss and mode == "auto":
                notes.append(f"“{a.title or a.keyword}” is written ({w} words) but NOT published: it needs a featured image and none could be made ({miss}). It publishes as soon as a picture exists.")
            elif mode != "auto":
                notes.append(f"“{a.title or a.keyword}” is written ({w} words) and waits in Blog Studio for you to publish.")
            elif (a.stats or {}).get("post_on") and (a.stats or {})["post_on"] > datetime.now(timezone.utc).date().isoformat():
                notes.append(f"“{a.title or a.keyword}” is written and ready: it goes live on {(a.stats or {})['post_on']}, as the posting calendar says.")
            elif (w < MIN_WORDS or warn > MAX_WARNINGS) and _stuck(a) and int((a.stats or {}).get("autopilot_tries", 1)) < 3:
                # it sat unpublished for 2 days: write it again (a new draft often clears the warnings) instead of blocking every new article
                n = int((a.stats or {}).get("autopilot_tries", 1))
                a.status, a.error, a.stats = "pending", None, {**(a.stats or {}), "autopilot_tries": n + 1}
                db.commit()
                threading.Thread(target=_write_in_background, args=(a.id,), daemon=True).start()
                return {"done": done, "note": " ".join(notes + [f"“{a.title or a.keyword}” had {w} words and {warn} warnings for 2 days: writing it again (attempt {n + 1} of 3)."])}
            elif w < MIN_WORDS or warn > MAX_WARNINGS:
                notes.append(f"“{a.title or a.keyword}” was not published: {w} words and {warn} warnings (it needs {MIN_WORDS}+ words and at most {MAX_WARNINGS} warnings). Open it in Blog Studio.")
            else:
                try:
                    url = _publish(db, b, a)
                    a.stats = {**(a.stats or {}), "autopilot_published_at": datetime.now(timezone.utc).isoformat()}
                    db.commit()
                    done += 1
                    notes.append(f"Published “{a.title or a.keyword}”: {url}")
                    _rebuild_site(db, b, notes)
                except Exception as exc:  # noqa: BLE001
                    db.rollback()
                    notes.append(f"Could not publish “{a.title or a.keyword}”: {str(exc)[:140]}")
    # an article still "generating" after 30 minutes lost its writer (the server was restarted): count it as failed so it is retried
    for a in mine:
        t = getattr(a, "updated_at", None) or getattr(a, "created_at", None)
        if a.status in ("pending", "generating") and t and datetime.now(timezone.utc) - t > timedelta(minutes=30):
            a.status, a.error = "failed", "Interrupted: the server stopped while this article was being written."
            db.commit()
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
    today = datetime.now(timezone.utc).date()
    slot = next((x for x in schedule(db, b) if x["state"] in ("planned", "no_topic") and x["date"] >= today.isoformat()), None)
    if not open_ and slot is not None and datetime.fromisoformat(slot["date"]).date() > today + timedelta(days=1):
        pc = pace(db, b)
        notes.append(f"Posting calendar ({pc['label'].lower()}, {pc['week']} posts a week): the next post is for {datetime.fromisoformat(slot['date']).strftime('%a %d %b')}, written the day before.")
        return {"done": done, "note": " ".join(notes)} if done else {"skipped": notes[-1]}
    if open_:
        notes.append("Not starting another article until the open one is dealt with.")
        return {"done": done, "note": " ".join(notes)} if (done or notes) else {"skipped": "An article is already open."}
    if not ai.is_configured():
        return {"done": done, "note": " ".join(notes) or "AI is not set up."} if done else {"skipped": "AI is not set up."}
    nxt = next((t for t in _topics_left(db, b)), None)
    if nxt is None:
        return {"done": done, "note": " ".join(notes) or "Every topic of the content plan already has an article."} if (done or notes) else {"skipped": "No unused topic in the content plan yet."}
    a = Article(business_id=b.id, topic=nxt["title"][:255], keyword=nxt["keyword"][:255], length="concise", status="pending", secondary_keywords=[" ".join(str(x).split())[:120] for x in (nxt.get("secondary") or []) if x][:10],
                stats={"autopilot": True, "autopilot_why": nxt.get("why"), "intent": nxt.get("intent"), "links_to": nxt.get("links_to"),
                                                                                  "post_on": (slot or {}).get("date") or today.isoformat()})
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
